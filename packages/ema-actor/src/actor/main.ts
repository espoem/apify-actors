import { Actor } from 'apify';
import {
	EMA_MAX_RESPONSE_BYTES,
	redactCredentials,
	scrapeEma,
	type EmaScrapeInput,
	type EmaTransport,
} from '@espoem/ema-epar-scraper';

interface ApifyProxyInput {
	readonly useApifyProxy?: boolean;
	readonly apifyProxyGroups?: readonly string[];
	readonly apifyProxyCountry?: string;
	readonly proxyUrls?: readonly string[];
}

interface EmaActorInput extends EmaScrapeInput {
	readonly proxyConfiguration?: ApifyProxyInput;
}

const DEFAULT_INPUT: EmaActorInput = {
	eparUrls: ['https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic'],
	maxRecords: 25,
	maxRequests: 100,
	minDelayMs: 6_000,
	proxyConfiguration: {
		useApifyProxy: true,
		apifyProxyGroups: ['RESIDENTIAL'],
		apifyProxyCountry: 'CZ',
	},
};

function createApifyTransport(): EmaTransport {
	return {
		async get(url, signal) {
			const response = await fetch(url, {
				method: 'GET',
				redirect: 'manual',
				signal,
				headers: {
					'user-agent': 'EmaEparApifyActor/1.0 (+https://www.ema.europa.eu; polite-rate-limited)',
					accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				},
			});
			const location = response.headers.get('location') ?? undefined;
			const body = response.status >= 300 && response.status < 400 ? '' : await response.text();
			if (Buffer.byteLength(body, 'utf8') > EMA_MAX_RESPONSE_BYTES) {
				throw new Error(`Response exceeded ${EMA_MAX_RESPONSE_BYTES} bytes.`);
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

async function runEmaActor(): Promise<void> {
	await Actor.init();

	try {
		const rawInput = (await Actor.getInput<Partial<EmaActorInput>>()) ?? {};
		const input: EmaActorInput = {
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
				process.env['HTTPS_PROXY'] = proxyUrl;
			}
		}

		const result = await scrapeEma(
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
			`Completed EMA EPAR run: extracted ${result.telemetry.recordsExtracted} medicines (${result.telemetry.recordsRejected} rejected).`,
		);
	} catch (error) {
		const message = redactCredentials(error instanceof Error ? error.message : String(error));
		await Actor.fail(`EMA EPAR Actor failed: ${message}`);
	}
}

void runEmaActor();
