import { load as loadHtml } from 'cheerio';
import { Effect } from 'effect';
import { ChargeMeter } from '@espoem/scraper-core/guardrails';
import { FriendlyRateLimiter } from '@espoem/scraper-core/rateLimiter';
import {
	DEFAULT_MAX_RESPONSE_BYTES,
	assertSafeRedirectTargetEffect,
	assertSafeResolvedAddressEffect,
	assertSafeTargetUrlEffect,
	readResponseTextWithLimitEffect,
	type HostAllowlist,
	type UrlSecurityPolicy,
} from '@espoem/scraper-core/security';
import type { PzrFetchFn, PzrHttpTransport } from './apiClient.ts';
import { PZR_PPE_EVENTS, type PraceZaRohemEmployerRating } from './contracts.ts';
import {
	CrawlExecutionError,
	ExtractionError,
	RateLimitError,
	SecurityPolicyError,
} from './errors.ts';
import {
	PZR_MAX_REDIRECT_HOPS,
	canCommitChargedRecord,
	canFollowRedirectHop,
	canReserveEnrichment,
} from './invariants.ts';

export const ARES_SEARCH_ENDPOINT =
	'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat';

export const PZR_ENRICHMENT_MIN_DELAY_MS = 500;

export const ARES_HOST_ALLOWLIST: HostAllowlist = {
	exactHosts: ['ares.gov.cz'],
	label: 'ARES (MF ČR)',
};

export const ARES_SECURITY_POLICY: UrlSecurityPolicy = {
	allowExternalHosts: false,
	allowlist: ARES_HOST_ALLOWLIST,
};

export const ATMOSKOP_HOST_ALLOWLIST: HostAllowlist = {
	exactHosts: ['www.atmoskop.cz', 'atmoskop.cz'],
	label: 'Atmoskop',
};

export const ATMOSKOP_SECURITY_POLICY: UrlSecurityPolicy = {
	allowExternalHosts: false,
	allowlist: ATMOSKOP_HOST_ALLOWLIST,
};

export interface AresCompanyInfo {
	readonly companyIco: string | null;
	readonly companyLegalForm: string | null;
	readonly companyAddress: string | null;
	readonly companyNace: string | null;
}

export interface EnrichmentOutcome<T> {
	readonly data: T | null;
	readonly cached: boolean;
	readonly charged: boolean;
	readonly limitReached: boolean;
}

export interface EnricherOptions {
	readonly enabled: boolean;
	readonly enablePayPerEvent: boolean;
	readonly transport?: PzrHttpTransport;
}

export interface AresEnricher {
	readonly enrich: (
		companyName: string,
	) => Effect.Effect<
		EnrichmentOutcome<AresCompanyInfo>,
		SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
		FriendlyRateLimiter | ChargeMeter
	>;
	readonly getCacheSize: () => number;
}

export interface AtmoskopEnricher {
	readonly enrich: (params: {
		readonly company: string;
		readonly atmoskopUrl: string | null;
	}) => Effect.Effect<
		EnrichmentOutcome<PraceZaRohemEmployerRating>,
		SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
		FriendlyRateLimiter | ChargeMeter
	>;
	readonly getCacheSize: () => number;
}

interface RawAresSidlo {
	readonly textovaAdresa?: string | null;
	readonly nazevUlice?: string | null;
	readonly cisloDomovni?: number | string | null;
	readonly nazevObce?: string | null;
	readonly psc?: number | string | null;
}

interface RawAresSubject {
	readonly ico?: string | null;
	readonly obchodniJmeno?: string | null;
	readonly pravniForma?: string | null;
	readonly sidlo?: RawAresSidlo | null;
	readonly czNace?: readonly string[] | null;
}

interface RawAresSearchResponse {
	readonly pocetCelkem?: number;
	readonly ekonomickeSubjekty?: readonly RawAresSubject[];
}

export function normalizeCompanyCacheKey(companyName: string): string {
	return companyName
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function normalizeAtmoskopUrlCacheKey(parsed: URL): string {
	const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
	const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
	return `url:${host}${pathname}`;
}

function fetchAllowlistedTextEffect(params: {
	readonly initialUrl: string;
	readonly policy: UrlSecurityPolicy;
	readonly method: 'GET' | 'POST';
	readonly headers: Readonly<Record<string, string>>;
	readonly body?: string;
	readonly transport?: PzrHttpTransport;
}): Effect.Effect<
	string,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return Effect.gen(function* () {
		const rateLimiter = yield* FriendlyRateLimiter;
		const transport = params.transport ?? {};
		const fetchFn: PzrFetchFn = transport.fetchImpl ?? ((url, init) => fetch(url, init));
		const maxResponseBytes = transport.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
		const maxRetries = transport.maxRetries ?? 2;

		let currentUrl = params.initialUrl;
		let redirectHops = 0;

		for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
			const parsed = yield* assertSafeTargetUrlEffect(currentUrl, params.policy);
			yield* assertSafeResolvedAddressEffect(parsed.toString(), {
				lookupImpl: transport.dnsLookup,
			});
			yield* rateLimiter.acquireSlot(parsed.hostname);

			const response = yield* Effect.tryPromise({
				try: () =>
					fetchFn(parsed.toString(), {
						method: params.method,
						redirect: 'manual',
						headers: {
							...params.headers,
							'User-Agent': rateLimiter.userAgent,
						},
						body: params.body,
					}),
				catch: (cause) =>
					new CrawlExecutionError({
						message: `Network request failed for ${parsed.toString()}`,
						cause,
					}),
			});

			if (response.status >= 300 && response.status < 400) {
				const locationHeader = response.headers.get('location') ?? '';
				if (!canFollowRedirectHop(redirectHops, PZR_MAX_REDIRECT_HOPS)) {
					return yield* Effect.fail(
						new SecurityPolicyError({
							url: parsed.toString(),
							reason: `Exceeded maximum redirect hop limit (${PZR_MAX_REDIRECT_HOPS}).`,
							category: 'invalid-url',
						}),
					);
				}
				const nextUrl = yield* assertSafeRedirectTargetEffect(
					parsed.toString(),
					locationHeader,
					params.policy,
				);
				currentUrl = nextUrl.toString();
				redirectHops += 1;
				attempt -= 1;
				continue;
			}

			if (response.status === 429 || response.status === 503) {
				const retryAfter = response.headers.get('retry-after');
				const backoffMs = yield* rateLimiter.recordRateLimit(parsed.hostname, attempt, retryAfter);
				if (attempt >= maxRetries) {
					return yield* Effect.fail(
						new RateLimitError({
							host: parsed.hostname,
							retryAfterMs: backoffMs,
							statusCode: response.status,
						}),
					);
				}
				continue;
			}

			if (!response.ok) {
				return yield* Effect.fail(
					new ExtractionError({
						url: parsed.toString(),
						reason: `External enrichment endpoint returned HTTP ${response.status}.`,
					}),
				);
			}

			return yield* readResponseTextWithLimitEffect(response, maxResponseBytes, parsed.toString());
		}

		return yield* Effect.fail(
			new CrawlExecutionError({
				message: `Exhausted retries for ${params.initialUrl}.`,
			}),
		);
	});
}

function formatAresAddress(sidlo: RawAresSidlo | null | undefined): string | null {
	if (!sidlo) return null;
	if (sidlo.textovaAdresa?.trim()) {
		return sidlo.textovaAdresa.trim();
	}
	const parts = [
		[
			sidlo.nazevUlice?.trim(),
			sidlo.cisloDomovni !== undefined && sidlo.cisloDomovni !== null
				? String(sidlo.cisloDomovni)
				: '',
		]
			.filter(Boolean)
			.join(' '),
		[
			sidlo.psc !== undefined && sidlo.psc !== null ? String(sidlo.psc) : '',
			sidlo.nazevObce?.trim(),
		]
			.filter(Boolean)
			.join(' '),
	].filter(Boolean);
	return parts.length > 0 ? parts.join(', ') : null;
}

function parseAresSubject(payload: RawAresSearchResponse): AresCompanyInfo | null {
	const first = payload.ekonomickeSubjekty?.[0];
	if (!first) return null;

	const companyIco = first.ico?.trim() || null;
	const companyLegalForm = first.pravniForma?.trim() || null;
	const companyAddress = formatAresAddress(first.sidlo);
	const firstNace = first.czNace?.find(
		(entry) => typeof entry === 'string' && entry.trim().length > 0,
	);
	const companyNace = firstNace?.trim() || null;

	if (!companyIco && !companyLegalForm && !companyAddress && !companyNace) {
		return null;
	}

	return {
		companyIco,
		companyLegalForm,
		companyAddress,
		companyNace,
	};
}

function parseNumericValue(raw: string | number | null | undefined): number | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
	const match = /-?\d+(?:[.,]\d+)?/.exec(raw.replace(/\u00A0/g, ' '));
	if (!match) return null;
	const parsed = Number.parseFloat(match[0].replace(',', '.'));
	return Number.isFinite(parsed) ? parsed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFiniteNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

interface ExtractedAtmoskopNextData {
	readonly overallScore: number | null;
	readonly reviewCount: number | null;
	readonly subScores: Record<string, number>;
}

function extractAtmoskopNextData($: ReturnType<typeof loadHtml>): ExtractedAtmoskopNextData {
	const raw = $('script#__NEXT_DATA__[type="application/json"], script#__NEXT_DATA__')
		.first()
		.text()
		.trim();
	if (!raw) {
		return { overallScore: null, reviewCount: null, subScores: {} };
	}

	try {
		const parsed: unknown = JSON.parse(raw);
		if (!isRecord(parsed)) {
			return { overallScore: null, reviewCount: null, subScores: {} };
		}
		const props = isRecord(parsed.props) ? parsed.props : null;
		const pageProps = props && isRecord(props.pageProps) ? props.pageProps : null;
		const apolloState =
			pageProps && isRecord(pageProps.initialApolloState) ? pageProps.initialApolloState : null;
		const rootQuery =
			apolloState && isRecord(apolloState.ROOT_QUERY) ? apolloState.ROOT_QUERY : null;

		if (!apolloState || !rootQuery) {
			return { overallScore: null, reviewCount: null, subScores: {} };
		}

		let profileOverview: Record<string, unknown> | null = null;
		for (const [key, value] of Object.entries(rootQuery)) {
			let candidate: unknown = value;
			if (isRecord(candidate) && typeof candidate['__ref'] === 'string') {
				candidate = apolloState[candidate['__ref']];
			}
			if (
				isRecord(candidate) &&
				(candidate['__typename'] === 'ProfileOverview' || key.startsWith('profileOverview('))
			) {
				profileOverview = candidate;
				break;
			}
		}

		if (!profileOverview) {
			return { overallScore: null, reviewCount: null, subScores: {} };
		}

		const overallScore = parseFiniteNumber(profileOverview.employerSatisfaction);
		const reviewCount = parseFiniteNumber(profileOverview.countOfReviews);
		const subScores: Record<string, number> = {};

		const colleagues = parseFiniteNumber(profileOverview.colleaguesSatisfaction);
		if (colleagues !== null) {
			subScores.colleagues = colleagues;
		}
		const boss = parseFiniteNumber(profileOverview.bossSatisfaction);
		if (boss !== null) {
			subScores.boss = boss;
		}

		return { overallScore, reviewCount, subScores };
	} catch {
		return { overallScore: null, reviewCount: null, subScores: {} };
	}
}

function hasAtmoskopRatingData(rating: PraceZaRohemEmployerRating): boolean {
	return (
		rating.overallScore !== null ||
		rating.reviewCount !== null ||
		Object.keys(rating.subScores).length > 0
	);
}

export function parseAtmoskopDetailHtml(html: string, url: string): PraceZaRohemEmployerRating {
	const $ = loadHtml(html);

	const nextData = extractAtmoskopNextData($);

	let jsonLdScore: number | null = null;
	let jsonLdReviews: number | null = null;
	$('script[type="application/ld+json"]').each((_idx, el) => {
		const raw = $(el).text().trim();
		if (!raw) return;
		try {
			const parsed: unknown = JSON.parse(raw);
			const candidates = Array.isArray(parsed) ? parsed : [parsed];
			for (const candidate of candidates) {
				if (candidate && typeof candidate === 'object' && 'aggregateRating' in candidate) {
					const agg = (candidate as { aggregateRating?: Record<string, unknown> }).aggregateRating;
					if (agg && typeof agg === 'object') {
						if (jsonLdScore === null) {
							jsonLdScore = parseNumericValue(
								agg.ratingValue as string | number | null | undefined,
							);
						}
						if (jsonLdReviews === null) {
							jsonLdReviews = parseNumericValue(
								agg.reviewCount as string | number | null | undefined,
							);
						}
					}
				}
			}
		} catch {
			// Ignore malformed JSON-LD blocks
		}
	});

	$('script, style, noscript, iframe, object, embed').remove();

	const summaryEl = $('[data-atmoskop-score]').first();
	const overallScore =
		nextData.overallScore ??
		parseNumericValue(summaryEl.attr('data-atmoskop-score')) ??
		parseNumericValue($('[data-rating]').first().attr('data-rating')) ??
		jsonLdScore;

	const reviewCount =
		nextData.reviewCount ??
		parseNumericValue(summaryEl.attr('data-review-count')) ??
		parseNumericValue($('[data-review-count]').first().attr('data-review-count')) ??
		jsonLdReviews;

	const subScores: Record<string, number> = { ...nextData.subScores };
	if (Object.keys(subScores).length === 0) {
		$('[data-subscore-label]').each((_idx, el) => {
			const label = ($(el).attr('data-subscore-label') ?? '').replace(/\s+/g, ' ').trim();
			const value = parseNumericValue($(el).attr('data-subscore-value') ?? $(el).text());
			if (label && value !== null) {
				subScores[label] = value;
			}
		});
	}

	if (Object.keys(subScores).length === 0) {
		$('.atmoskop-subscore, .rating-category').each((_idx, el) => {
			const label = $(el).find('.label, .name, span').first().text().replace(/\s+/g, ' ').trim();
			const valueText = $(el).find('.value, .score, strong').first().text();
			const value = parseNumericValue(valueText);
			if (label && value !== null) {
				subScores[label] = value;
			}
		});
	}

	return {
		url,
		overallScore,
		reviewCount,
		subScores,
	};
}

export function makeAresEnricher(options: EnricherOptions): AresEnricher {
	const cache = new Map<string, AresCompanyInfo | null>();

	return {
		enrich: (companyName: string) =>
			Effect.gen(function* () {
				const cacheKey = normalizeCompanyCacheKey(companyName);
				if (!options.enabled || !cacheKey) {
					return { data: null, cached: false, charged: false, limitReached: false };
				}

				if (cache.has(cacheKey)) {
					return {
						data: cache.get(cacheKey) ?? null,
						cached: true,
						charged: false,
						limitReached: false,
					};
				}

				const chargeMeter = yield* ChargeMeter;
				const alreadyExhausted = yield* chargeMeter.isLimitReached();
				if (!canReserveEnrichment(options.enabled, false, alreadyExhausted)) {
					return {
						data: null,
						cached: false,
						charged: false,
						limitReached: alreadyExhausted,
					};
				}

				const bodyText = yield* fetchAllowlistedTextEffect({
					initialUrl: ARES_SEARCH_ENDPOINT,
					policy: ARES_SECURITY_POLICY,
					method: 'POST',
					headers: {
						Accept: 'application/json',
						'Content-Type': 'application/json',
					},
					body: JSON.stringify({
						obchodniJmeno: companyName.trim(),
						start: 0,
						pocet: 1,
					}),
					transport: options.transport,
				});

				const parsed = yield* Effect.try({
					try: () => JSON.parse(bodyText) as RawAresSearchResponse,
					catch: (cause) =>
						new ExtractionError({
							url: ARES_SEARCH_ENDPOINT,
							reason: `Failed to parse ARES JSON response: ${cause instanceof Error ? cause.message : String(cause)}`,
						}),
				});

				const info = parseAresSubject(parsed);
				if (!info) {
					cache.set(cacheKey, null);
					return {
						data: null,
						cached: false,
						charged: false,
						limitReached: false,
					};
				}

				let charged = false;
				if (options.enablePayPerEvent) {
					const chargeResult = yield* chargeMeter.charge(PZR_PPE_EVENTS.COMPANY_INFO, 1);
					if (
						!canCommitChargedRecord(chargeResult.chargedCount, chargeResult.eventChargeLimitReached)
					) {
						return {
							data: null,
							cached: false,
							charged: false,
							limitReached: true,
						};
					}
					charged = chargeResult.chargedCount > 0;
				}

				cache.set(cacheKey, info);

				return {
					data: info,
					cached: false,
					charged,
					limitReached: false,
				};
			}),
		getCacheSize: () => cache.size,
	};
}

export function makeAtmoskopEnricher(options: EnricherOptions): AtmoskopEnricher {
	const cache = new Map<string, PraceZaRohemEmployerRating | null>();

	return {
		enrich: (params: { readonly company: string; readonly atmoskopUrl: string | null }) =>
			Effect.gen(function* () {
				if (!options.enabled || !params.atmoskopUrl?.trim()) {
					return { data: null, cached: false, charged: false, limitReached: false };
				}

				// Validate URL allowlist before checking/reserving PPE charges so invalid hosts never bill.
				const parsedUrl = yield* assertSafeTargetUrlEffect(
					params.atmoskopUrl.trim(),
					ATMOSKOP_SECURITY_POLICY,
				);
				const urlKey = normalizeAtmoskopUrlCacheKey(parsedUrl);
				const companyKey = normalizeCompanyCacheKey(params.company);

				if (cache.has(urlKey)) {
					return {
						data: cache.get(urlKey) ?? null,
						cached: true,
						charged: false,
						limitReached: false,
					};
				}
				if (companyKey && cache.has(`company:${companyKey}`)) {
					return {
						data: cache.get(`company:${companyKey}`) ?? null,
						cached: true,
						charged: false,
						limitReached: false,
					};
				}

				const chargeMeter = yield* ChargeMeter;
				const alreadyExhausted = yield* chargeMeter.isLimitReached();
				if (!canReserveEnrichment(options.enabled, false, alreadyExhausted)) {
					return {
						data: null,
						cached: false,
						charged: false,
						limitReached: alreadyExhausted,
					};
				}

				const html = yield* fetchAllowlistedTextEffect({
					initialUrl: parsedUrl.toString(),
					policy: ATMOSKOP_SECURITY_POLICY,
					method: 'GET',
					headers: {
						Accept: 'text/html,application/xhtml+xml;q=0.9',
						'Accept-Language': 'cs-CZ,cs;q=0.9',
					},
					transport: options.transport,
				});

				const rating = parseAtmoskopDetailHtml(html, parsedUrl.toString());
				if (!hasAtmoskopRatingData(rating)) {
					cache.set(urlKey, null);
					if (companyKey) {
						cache.set(`company:${companyKey}`, null);
					}
					return {
						data: null,
						cached: false,
						charged: false,
						limitReached: false,
					};
				}

				let charged = false;
				if (options.enablePayPerEvent) {
					const chargeResult = yield* chargeMeter.charge(PZR_PPE_EVENTS.EMPLOYER_RATING, 1);
					if (
						!canCommitChargedRecord(chargeResult.chargedCount, chargeResult.eventChargeLimitReached)
					) {
						return {
							data: null,
							cached: false,
							charged: false,
							limitReached: true,
						};
					}
					charged = chargeResult.chargedCount > 0;
				}

				cache.set(urlKey, rating);
				if (companyKey) {
					cache.set(`company:${companyKey}`, rating);
				}

				return {
					data: rating,
					cached: false,
					charged,
					limitReached: false,
				};
			}),
		getCacheSize: () => cache.size,
	};
}
