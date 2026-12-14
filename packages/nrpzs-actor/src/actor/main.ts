import { Actor } from 'apify';
import {
	NRPZS_MAX_RESPONSE_BYTES,
	scrapeNrpzs,
	type NrpzsScrapeInput,
	type NrpzsTransport,
} from '@espoem/nrpzs-scraper';

interface ApifyProxyInput {
	readonly useApifyProxy?: boolean;
	readonly apifyProxyGroups?: readonly string[];
	readonly apifyProxyCountry?: string;
	readonly proxyUrls?: readonly string[];
}

interface NrpzsActorInput extends NrpzsScrapeInput {
	readonly proxyConfiguration?: ApifyProxyInput;
}

const DEFAULT_INPUT: NrpzsActorInput = {
	startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642',
	maxRecords: 25,
	maxRequests: 200,
	minDelayMs: 1_000,
	extractContacts: false,
	proxyConfiguration: {
		useApifyProxy: true,
		apifyProxyGroups: ['RESIDENTIAL'],
		apifyProxyCountry: 'CZ',
	},
};

function createApifyTransport(proxyUrl?: string): NrpzsTransport {
	return {
		async get(url, signal) {
			const init: RequestInit & { dispatcher?: unknown } = {
				method: 'GET',
				redirect: 'error',
				signal,
				headers: {
					'user-agent': 'NrpzsApifyActor/1.0 (+https://nrpzs.uzis.cz; polite-rate-limited)',
					accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				},
			};
			if (proxyUrl) {
				// Node 26 / undici supports HTTP_PROXY/HTTPS_PROXY or ProxyAgent via fetch; keep URL out of logs.
				process.env['HTTPS_PROXY'] = proxyUrl;
			}
			const response = await fetch(url, init);
			const body = await response.text();
			if (Buffer.byteLength(body, 'utf8') > NRPZS_MAX_RESPONSE_BYTES) {
				throw new Error(`Response exceeded ${NRPZS_MAX_RESPONSE_BYTES} bytes.`);
			}
			return { status: response.status, body, url: response.url || url.toString() };
		},
	};
}

async function runNrpzsActor(): Promise<void> {
	await Actor.init();

	try {
		const rawInput = (await Actor.getInput<Partial<NrpzsActorInput>>()) ?? {};
		const input: NrpzsActorInput = {
			...DEFAULT_INPUT,
			...rawInput,
			enablePayPerEvent: Actor.isAtHome() ? true : (rawInput.enablePayPerEvent ?? false),
		};

		let proxyUrl: string | undefined;
		if (Actor.isAtHome() && input.proxyConfiguration) {
			const proxyConfig = input.proxyConfiguration.useApifyProxy
				? await Actor.createProxyConfiguration({
						groups: input.proxyConfiguration.apifyProxyGroups
							? [...input.proxyConfiguration.apifyProxyGroups]
							: undefined,
						countryCode: input.proxyConfiguration.apifyProxyCountry,
					})
				: input.proxyConfiguration.proxyUrls?.length
					? await Actor.createProxyConfiguration({
							proxyUrls: [...input.proxyConfiguration.proxyUrls],
						})
					: undefined;
			proxyUrl = await proxyConfig?.newUrl();
		}

		const result = await scrapeNrpzs(input, {
			transport: createApifyTransport(proxyUrl),
			sink: async (record) => {
				await Actor.pushData(record);
			},
			charge: async (eventName, count) => {
				if (!Actor.isAtHome()) {
					return { chargedCount: count, eventChargeLimitReached: false };
				}
				const chargeResult = await Actor.charge({ eventName, count });
				return {
					chargedCount: chargeResult.chargedCount ?? count,
					eventChargeLimitReached: chargeResult.eventChargeLimitReached,
				};
			},
		});

		await Actor.setValue('RUN_SUMMARY', result.telemetry);
		await Actor.exit(
			`Completed NRPZS run: extracted ${result.telemetry.recordsExtracted} providers (${result.telemetry.recordsRejected} rejected).`,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await Actor.fail(`NRPZS Actor failed: ${message}`);
	}
}

void runNrpzsActor();
