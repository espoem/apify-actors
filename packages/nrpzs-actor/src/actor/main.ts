import { Actor } from 'apify';
import {
	NRPZS_MAX_RESPONSE_BYTES,
	redactCredentials,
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

function createApifyTransport(): NrpzsTransport {
	return {
		async get(url, signal) {
			const response = await fetch(url, {
				method: 'GET',
				redirect: 'manual',
				signal,
				headers: {
					'user-agent': 'NrpzsApifyActor/1.0 (+https://nrpzs.uzis.cz; polite-rate-limited)',
					accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				},
			});
			const location = response.headers.get('location') ?? undefined;
			const body = response.status >= 300 && response.status < 400 ? '' : await response.text();
			if (Buffer.byteLength(body, 'utf8') > NRPZS_MAX_RESPONSE_BYTES) {
				throw new Error(`Response exceeded ${NRPZS_MAX_RESPONSE_BYTES} bytes.`);
			}
			return {
				status: response.status,
				body,
				url: response.url || url.toString(),
				headers: location ? { location } : undefined,
			};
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
			const proxyUrl = await proxyConfig?.newUrl();
			if (proxyUrl) {
				// Configured once per Actor run before crawling; never logged or serialized.
				process.env['HTTPS_PROXY'] = proxyUrl;
			}
		}

		const result = await scrapeNrpzs(
			{ ...input, retainRecords: false },
			{
				transport: createApifyTransport(),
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
			},
		);

		await Actor.setValue('RUN_SUMMARY', result.telemetry);
		await Actor.exit(
			`Completed NRPZS run: extracted ${result.telemetry.recordsExtracted} providers (${result.telemetry.recordsRejected} rejected).`,
		);
	} catch (error) {
		const message = redactCredentials(error instanceof Error ? error.message : String(error));
		await Actor.fail(`NRPZS Actor failed: ${message}`);
	}
}

void runNrpzsActor();
