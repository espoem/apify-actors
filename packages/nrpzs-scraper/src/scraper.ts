import { load as loadHtml } from 'cheerio';
import { Effect } from 'effect';
import {
	assertSafeRedirectTarget,
	assertSafeResolvedAddress,
	assertSafeTargetUrl,
	makeChargeMeter,
	makeFriendlyRateLimiter,
	readResponseTextWithLimit,
} from '@espoem/scraper-core';
import {
	districtOfList,
	extractListLinks,
	extractProviderCandidate,
	validateProviderRecord,
	type ListContext,
	type ProviderRecord,
} from './extract.ts';

export interface HostAllowlist {
	readonly exactHosts?: readonly string[];
	readonly hostPatterns?: readonly RegExp[];
	readonly label?: string;
}

export interface ResolvedAddressRecord {
	readonly address: string;
	readonly family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<readonly ResolvedAddressRecord[]>;

export interface ChargeAttemptResult {
	readonly chargedCount: number;
	readonly eventChargeLimitReached: boolean;
}

export type ExternalChargeCallback = (
	eventName: string,
	count: number,
) => Promise<ChargeAttemptResult>;

export interface PpeChargeLedger {
	readonly enabled: boolean;
	readonly limitReached: boolean;
	readonly events: Readonly<Record<string, number>>;
	readonly totalEvents: number;
}

export const NRPZS_ALLOWED_HOSTS: HostAllowlist = Object.freeze({
	exactHosts: ['nrpzs.uzis.cz'],
});

export const NRPZS_PPE_EVENTS = Object.freeze({
	actorStart: 'actor-start',
	providerRecord: 'provider-record',
});

export const NRPZS_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const NRPZS_MAX_REDIRECTS = 3;

export interface NrpzsScrapeInput {
	readonly startUrl: string;
	readonly maxRecords?: number;
	readonly maxRequests?: number;
	readonly minDelayMs?: number;
	readonly requestTimeoutMs?: number;
	readonly maxRetries?: number;
	/** Explicit opt-in for provider contact fields (phone/email/website). Default: false. */
	readonly extractContacts?: boolean;
	readonly enablePayPerEvent?: boolean;
	/** Retain extracted records in memory. Defaults to `false` when `deps.sink` is provided (streaming O(1) memory). */
	readonly retainRecords?: boolean;
}

export interface HttpResponseLike {
	readonly status: number;
	readonly body: string;
	readonly url?: string;
	readonly headers?: Readonly<Record<string, string | undefined>>;
}

export interface NrpzsTransport {
	get(url: URL, signal?: AbortSignal): Promise<HttpResponseLike>;
}

export interface NrpzsScrapeDeps {
	readonly transport?: NrpzsTransport;
	readonly rateLimiter?: { acquire(host: string): Promise<void> };
	readonly sink?: (record: ProviderRecord) => Promise<void>;
	readonly charge?: ExternalChargeCallback;
	readonly dnsLookup?: DnsLookupFn;
	readonly allowlist?: HostAllowlist;
	readonly signal?: AbortSignal;
	readonly userAgent?: string;
}

export interface NrpzsScrapeTelemetry {
	readonly startUrl: string;
	readonly requestsMade: number;
	readonly recordsExtracted: number;
	readonly recordsRejected: number;
	readonly stoppedByChargeLimit: boolean;
	readonly chargeLedger: PpeChargeLedger;
	readonly warnings: readonly string[];
}

export interface NrpzsScrapeResult {
	readonly records: readonly ProviderRecord[];
	readonly telemetry: NrpzsScrapeTelemetry;
}

const DEFAULT_USER_AGENT = 'NrpzsResearchBot/1.0 (+https://nrpzs.uzis.cz; polite-rate-limited)';

export const noopChargeCallback: ExternalChargeCallback = async (
	_eventName: string,
	count: number,
): Promise<ChargeAttemptResult> => ({
	chargedCount: count,
	eventChargeLimitReached: false,
});

export function redactCredentials(text: string): string {
	return text.replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]@');
}

function createDefaultTransport(userAgent: string): NrpzsTransport {
	return {
		async get(url, signal) {
			const response = await fetch(url, {
				method: 'GET',
				redirect: 'manual',
				signal,
				headers: {
					'user-agent': userAgent,
					accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				},
			});
			const location = response.headers.get('location') ?? undefined;
			const body =
				response.status >= 300 && response.status < 400
					? ''
					: await readResponseTextWithLimit(response, NRPZS_MAX_RESPONSE_BYTES);
			return {
				status: response.status,
				body,
				url: response.url || url.toString(),
				headers: location ? { location } : undefined,
			};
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
		await assertSafeResolvedAddress(safeUrl.toString(), { lookupImpl: dnsLookup });
	}
	return safeUrl;
}

function composeTimeoutSignal(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal {
	const timeoutSignal = AbortSignal.timeout(timeoutMs);
	return callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
}

export async function scrapeNrpzs(
	input: NrpzsScrapeInput,
	deps: NrpzsScrapeDeps = {},
): Promise<NrpzsScrapeResult> {
	const maxRecords = Math.max(1, Math.min(input.maxRecords ?? 25, 10_000));
	const maxRequests = Math.max(1, Math.min(input.maxRequests ?? 200, 20_000));
	const requestTimeoutMs = Math.max(1_000, Math.min(input.requestTimeoutMs ?? 15_000, 60_000));
	const maxRetries = Math.max(0, Math.min(input.maxRetries ?? 2, 5));
	const extractContacts = input.extractContacts ?? false;
	const retainRecords = input.retainRecords ?? deps.sink === undefined;
	const allowlist = deps.allowlist ?? NRPZS_ALLOWED_HOSTS;
	const transport = deps.transport ?? createDefaultTransport(deps.userAgent ?? DEFAULT_USER_AGENT);

	const builtInLimiter = deps.rateLimiter
		? undefined
		: makeFriendlyRateLimiter({
				minDelayMs: input.minDelayMs ?? 1_000,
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
	const records: ProviderRecord[] = [];
	const seenIds = new Set<string>();
	const visitedUrls = new Set<string>();
	let requestsMade = 0;
	let recordsExtracted = 0;
	let recordsRejected = 0;
	let stoppedByChargeLimit = false;

	const startCharge = await Effect.runPromise(chargeMeter.charge(NRPZS_PPE_EVENTS.actorStart, 1));
	if (startCharge.eventChargeLimitReached) {
		stoppedByChargeLimit = true;
	}

	const startSafeUrl = await assertSafeUrl(input.startUrl, allowlist, deps.dnsLookup);

	interface QueueItem {
		readonly kind: 'list' | 'detail';
		readonly url: string;
		readonly context?: ListContext;
	}

	const queue: QueueItem[] = [{ kind: 'list', url: startSafeUrl.toString() }];

	async function fetchWithGuards(initialUrl: URL): Promise<HttpResponseLike | null> {
		let currentUrl = initialUrl;
		let redirects = 0;

		for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
			await acquireSlot(currentUrl.hostname);
			requestsMade += 1;
			const response = await transport.get(
				currentUrl,
				composeTimeoutSignal(requestTimeoutMs, deps.signal),
			);

			if (response.status >= 300 && response.status < 400) {
				const location = response.headers?.['location'];
				if (!location || redirects >= NRPZS_MAX_REDIRECTS) {
					warnings.push(`Blocked redirect loop or missing Location at ${currentUrl.pathname}`);
					return null;
				}
				currentUrl = assertSafeRedirectTarget(currentUrl.toString(), location, {
					allowExternalHosts: false,
					allowlist,
				});
				if (deps.dnsLookup) {
					await assertSafeResolvedAddress(currentUrl.toString(), { lookupImpl: deps.dnsLookup });
				}
				redirects += 1;
				attempt -= 1;
				continue;
			}

			if ((response.status === 429 || response.status === 503) && attempt < maxRetries) {
				continue;
			}

			return response;
		}
		return null;
	}

	while (
		queue.length > 0 &&
		!stoppedByChargeLimit &&
		recordsExtracted < maxRecords &&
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
		const response = await fetchWithGuards(targetUrl);
		if (!response) {
			continue;
		}
		if (response.status >= 400) {
			warnings.push(`HTTP ${response.status} for ${targetUrl.pathname}`);
			continue;
		}
		if (Buffer.byteLength(response.body, 'utf8') > NRPZS_MAX_RESPONSE_BYTES) {
			warnings.push(
				`Response exceeded ${NRPZS_MAX_RESPONSE_BYTES} bytes for ${targetUrl.pathname}`,
			);
			continue;
		}

		const $ = loadHtml(response.body);

		if (item.kind === 'list') {
			const context = districtOfList($);
			if (!context) {
				warnings.push(
					`List page ${targetUrl.pathname} had no recognized okres district selection.`,
				);
				continue;
			}
			const { detailUrls, nextListUrls } = extractListLinks($, targetUrl.toString());
			for (const detailUrl of detailUrls) {
				if (!visitedUrls.has(detailUrl)) {
					queue.push({ kind: 'detail', url: detailUrl, context });
				}
			}
			for (const nextUrl of nextListUrls) {
				if (!visitedUrls.has(nextUrl)) {
					queue.push({ kind: 'list', url: nextUrl });
				}
			}
			continue;
		}

		const candidate = extractProviderCandidate($, item.context ?? {}, targetUrl.toString(), {
			extractContacts,
		});
		const validation = validateProviderRecord(candidate);
		if (!validation.valid) {
			recordsRejected += 1;
			warnings.push(
				`Rejected record at ${targetUrl.pathname}: ${validation.issues.map((i) => `${i.path}:${i.rule}`).join(', ')}`,
			);
			continue;
		}

		const dedupeKey = `${validation.record.ico}:${validation.record.place_of_care_id}`;
		if (seenIds.has(dedupeKey)) {
			continue;
		}

		const recordCharge = await Effect.runPromise(
			chargeMeter.charge(NRPZS_PPE_EVENTS.providerRecord, 1),
		);
		if (recordCharge.eventChargeLimitReached) {
			stoppedByChargeLimit = true;
			break;
		}

		seenIds.add(dedupeKey);
		recordsExtracted += 1;
		if (retainRecords) {
			records.push(validation.record);
		}
		if (deps.sink) {
			await deps.sink(validation.record);
		}
	}

	const chargeLedger = await Effect.runPromise(chargeMeter.getLedger());
	return {
		records,
		telemetry: {
			startUrl: startSafeUrl.toString(),
			requestsMade,
			recordsExtracted,
			recordsRejected,
			stoppedByChargeLimit,
			chargeLedger,
			warnings: warnings.map(redactCredentials),
		},
	};
}

export function scrapeNrpzsEffect(
	input: NrpzsScrapeInput,
	deps: NrpzsScrapeDeps = {},
): Effect.Effect<NrpzsScrapeResult, Error> {
	return Effect.tryPromise({
		try: () => scrapeNrpzs(input, deps),
		catch: (cause) =>
			new Error(redactCredentials(cause instanceof Error ? cause.message : String(cause))),
	});
}
