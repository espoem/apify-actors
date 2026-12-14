import { load as loadHtml } from 'cheerio';
import { Effect } from 'effect';
import {
	assertSafeResolvedAddress,
	assertSafeTargetUrl,
	makeChargeMeter,
	makeFriendlyRateLimiter,
	readResponseTextWithLimit,
	type ChargeAttemptResult,
	type DnsLookupFn,
	type ExternalChargeCallback,
	type HostAllowlist,
	type PpeChargeLedger,
} from '@espoem/scraper-core';
import {
	extractEmaListLinks,
	extractMedicineCandidate,
	validateMedicineRecord,
	type MedicineRecord,
} from './extract.ts';

export const EMA_ALLOWED_HOSTS: HostAllowlist = Object.freeze({
	exactHosts: ['www.ema.europa.eu'],
});

export const EMA_PPE_EVENTS = Object.freeze({
	actorStart: 'actor-start',
	medicineRecord: 'medicine-record',
});

export const EMA_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export interface EmaScrapeInput {
	readonly eparUrls?: readonly string[];
	readonly startUrl?: string;
	readonly maxRecords?: number;
	readonly maxRequests?: number;
	readonly minDelayMs?: number;
	readonly enablePayPerEvent?: boolean;
}

export interface HttpResponseLike {
	readonly status: number;
	readonly body: string;
	readonly url?: string;
}

export interface EmaTransport {
	get(url: URL, signal?: AbortSignal): Promise<HttpResponseLike>;
}

export interface EmaScrapeDeps {
	readonly transport?: EmaTransport;
	readonly rateLimiter?: { acquire(host: string): Promise<void> };
	readonly sink?: (record: MedicineRecord) => Promise<void>;
	readonly charge?: ExternalChargeCallback;
	readonly dnsLookup?: DnsLookupFn;
	readonly allowlist?: HostAllowlist;
	readonly allowHttp?: boolean;
	readonly signal?: AbortSignal;
	readonly userAgent?: string;
}

export interface EmaScrapeTelemetry {
	readonly requestsMade: number;
	readonly recordsExtracted: number;
	readonly recordsRejected: number;
	readonly stoppedByChargeLimit: boolean;
	readonly chargeLedger: PpeChargeLedger;
	readonly warnings: readonly string[];
}

export interface EmaScrapeResult {
	readonly records: readonly MedicineRecord[];
	readonly telemetry: EmaScrapeTelemetry;
}

const DEFAULT_USER_AGENT =
	'EmaEparResearchBot/1.0 (+https://www.ema.europa.eu; polite-rate-limited)';

export const noopChargeCallback: ExternalChargeCallback = async (
	_eventName: string,
	count: number,
): Promise<ChargeAttemptResult> => ({
	chargedCount: count,
	eventChargeLimitReached: false,
});

function createDefaultTransport(userAgent: string): EmaTransport {
	return {
		async get(url, signal) {
			const response = await fetch(url, {
				method: 'GET',
				redirect: 'error',
				signal,
				headers: {
					'user-agent': userAgent,
					accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				},
			});
			const body = await readResponseTextWithLimit(response, EMA_MAX_RESPONSE_BYTES);
			return { status: response.status, body, url: response.url || url.toString() };
		},
	};
}

async function assertSafeUrl(
	rawUrl: string,
	allowlist: HostAllowlist,
	dnsLookup?: DnsLookupFn,
): Promise<URL> {
	const safeUrl = assertSafeTargetUrl(rawUrl, {
		allowExternalHosts: false,
		allowlist,
	});
	if (dnsLookup) {
		await assertSafeResolvedAddress(safeUrl.hostname, { lookupImpl: dnsLookup });
	}
	return safeUrl;
}

export async function scrapeEma(
	input: EmaScrapeInput,
	deps: EmaScrapeDeps = {},
): Promise<EmaScrapeResult> {
	const maxRecords = Math.max(1, Math.min(input.maxRecords ?? 25, 10_000));
	const maxRequests = Math.max(1, Math.min(input.maxRequests ?? 100, 10_000));
	const allowlist = deps.allowlist ?? EMA_ALLOWED_HOSTS;
	const transport = deps.transport ?? createDefaultTransport(deps.userAgent ?? DEFAULT_USER_AGENT);

	const builtInLimiter = deps.rateLimiter
		? undefined
		: makeFriendlyRateLimiter({
				minDelayMs: input.minDelayMs ?? 6_000,
				jitterRatio: 0,
				maxBackoffMs: 30_000,
				userAgent: deps.userAgent ?? DEFAULT_USER_AGENT,
			});

	const acquireSlot = async (host: string): Promise<void> => {
		if (deps.rateLimiter) {
			await deps.rateLimiter.acquire(host);
		} else if (builtInLimiter) {
			await Effect.runPromise(builtInLimiter.acquireSlot(host));
		}
	};

	const chargeMeter = makeChargeMeter({
		enabled: input.enablePayPerEvent ?? false,
		externalCharge: deps.charge ?? noopChargeCallback,
	});

	const warnings: string[] = [];
	const records: MedicineRecord[] = [];
	const seenProducts = new Set<string>();
	const visitedUrls = new Set<string>();
	let requestsMade = 0;
	let recordsRejected = 0;
	let stoppedByChargeLimit = false;

	const startCharge = await Effect.runPromise(chargeMeter.charge(EMA_PPE_EVENTS.actorStart, 1));
	if (startCharge.eventChargeLimitReached) {
		stoppedByChargeLimit = true;
	}

	interface QueueItem {
		readonly kind: 'list' | 'detail';
		readonly url: string;
	}

	const queue: QueueItem[] = [];
	if (input.startUrl) {
		const safeStart = await assertSafeUrl(input.startUrl, allowlist, deps.dnsLookup);
		queue.push({ kind: 'list', url: safeStart.toString() });
	}
	for (const rawEparUrl of input.eparUrls ?? []) {
		const safeEpar = await assertSafeUrl(rawEparUrl, allowlist, deps.dnsLookup);
		queue.push({ kind: 'detail', url: safeEpar.toString() });
	}

	while (
		queue.length > 0 &&
		!stoppedByChargeLimit &&
		records.length < maxRecords &&
		requestsMade < maxRequests
	) {
		if (deps.signal?.aborted) {
			warnings.push('Scrape aborted by AbortSignal.');
			break;
		}

		const item = queue.shift();
		if (!item || visitedUrls.has(item.url)) {
			continue;
		}
		visitedUrls.add(item.url);

		const targetUrl = await assertSafeUrl(item.url, allowlist, deps.dnsLookup);
		await acquireSlot(targetUrl.hostname);

		requestsMade += 1;
		const response = await transport.get(targetUrl, deps.signal);
		if (response.status >= 400) {
			warnings.push(`HTTP ${response.status} for ${targetUrl.pathname}`);
			continue;
		}
		if (Buffer.byteLength(response.body, 'utf8') > EMA_MAX_RESPONSE_BYTES) {
			warnings.push(`Response exceeded ${EMA_MAX_RESPONSE_BYTES} bytes for ${targetUrl.pathname}`);
			continue;
		}

		const $ = loadHtml(response.body);

		if (item.kind === 'list') {
			const { detailUrls, nextListUrls } = extractEmaListLinks($, targetUrl.toString());
			for (const detailUrl of detailUrls) {
				if (!visitedUrls.has(detailUrl)) {
					queue.push({ kind: 'detail', url: detailUrl });
				}
			}
			for (const nextUrl of nextListUrls) {
				if (!visitedUrls.has(nextUrl)) {
					queue.push({ kind: 'list', url: nextUrl });
				}
			}
			continue;
		}

		const candidate = extractMedicineCandidate($, targetUrl.toString());
		const validation = validateMedicineRecord(candidate);
		if (!validation.valid) {
			recordsRejected += 1;
			warnings.push(
				`Rejected record at ${targetUrl.pathname}: ${validation.issues.map((i) => `${i.path}:${i.rule}`).join(', ')}`,
			);
			continue;
		}

		if (seenProducts.has(validation.record.product_number)) {
			continue;
		}

		const recordCharge = await Effect.runPromise(
			chargeMeter.charge(EMA_PPE_EVENTS.medicineRecord, 1),
		);
		if (recordCharge.eventChargeLimitReached) {
			stoppedByChargeLimit = true;
			break;
		}

		seenProducts.add(validation.record.product_number);
		records.push(validation.record);
		if (deps.sink) {
			await deps.sink(validation.record);
		}
	}

	const chargeLedger = await Effect.runPromise(chargeMeter.getLedger());
	return {
		records,
		telemetry: {
			requestsMade,
			recordsExtracted: records.length,
			recordsRejected,
			stoppedByChargeLimit,
			chargeLedger,
			warnings,
		},
	};
}

export function scrapeEmaEffect(
	input: EmaScrapeInput,
	deps: EmaScrapeDeps = {},
): Effect.Effect<EmaScrapeResult, Error> {
	return Effect.tryPromise({
		try: () => scrapeEma(input, deps),
		catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
	});
}
