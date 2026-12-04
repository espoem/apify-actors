import { Effect } from 'effect';
import {
	DEFAULT_MAX_RESPONSE_BYTES,
	assertSafeRedirectTargetEffect,
	assertSafeResolvedAddressEffect,
	assertSafeTargetUrlEffect,
	readResponseTextWithLimitEffect,
	type DnsLookupFn,
	type HostAllowlist,
	type UrlSecurityPolicy,
} from '@espoem/scraper-core/security';
import { FriendlyRateLimiter } from '@espoem/scraper-core/rateLimiter';
import type {
	PraceZaRohemActorInput,
	PzrEducationLevel,
	PzrEmploymentType,
	PzrSalaryPeriod,
	PzrSortOrder,
} from './contracts.ts';
import {
	CrawlExecutionError,
	ExtractionError,
	RateLimitError,
	SecurityPolicyError,
} from './errors.ts';
import {
	PZR_MAX_OFFSET_CEILING,
	PZR_MAX_REDIRECT_HOPS,
	canFollowRedirectHop,
} from './invariants.ts';

export const PZR_ORIGIN = 'https://www.pracezarohem.cz';

export const PZR_HOST_ALLOWLIST: HostAllowlist = {
	exactHosts: ['www.pracezarohem.cz'],
	label: 'Práce za Rohem',
};

export const PZR_SECURITY_POLICY: UrlSecurityPolicy = {
	allowExternalHosts: false,
	allowlist: PZR_HOST_ALLOWLIST,
};

export const PZR_EMPLOYMENT_TYPE_CODES: Readonly<Record<PzrEmploymentType, string>> = {
	'full-time': '201300001',
	'part-time': '201300002',
	temporary: '201300004',
};

export const PZR_CODE_TO_EMPLOYMENT_TYPE: Readonly<Record<string, PzrEmploymentType>> = {
	'201300001': 'full-time',
	'201300002': 'part-time',
	'201300004': 'temporary',
};

export const PZR_EDUCATION_CODES: Readonly<Record<PzrEducationLevel, string>> = {
	any: '203400008',
	elementary: '203400001',
	apprenticeship: '203400002',
	secondary: '203400003',
	university: '203400005',
};

export const PZR_CODE_TO_EDUCATION: Readonly<Record<string, PzrEducationLevel>> = {
	'203400008': 'any',
	'203400001': 'elementary',
	'203400002': 'apprenticeship',
	'203400003': 'secondary',
	'203400005': 'university',
};

export const PZR_SALARY_PERIOD_CODES: Readonly<Record<PzrSalaryPeriod, string>> = {
	month: '209800002',
	hour: '209800004',
};

export const PZR_CODE_TO_SALARY_PERIOD: Readonly<Record<string, PzrSalaryPeriod>> = {
	'209800002': 'month',
	'209800004': 'hour',
};

export interface PzrCzechRegion {
	readonly slug: string;
	readonly name: string;
	readonly lat: number;
	readonly lon: number;
}

export const PZR_CZECH_REGIONS: readonly PzrCzechRegion[] = [
	{ slug: 'hlavni-mesto-praha', name: 'Hlavní město Praha', lat: 50.0755, lon: 14.4378 },
	{ slug: 'stredocesky-kraj', name: 'Středočeský kraj', lat: 49.8782, lon: 14.9363 },
	{ slug: 'jihocesky-kraj', name: 'Jihočeský kraj', lat: 48.9745, lon: 14.4743 },
	{ slug: 'plzensky-kraj', name: 'Plzeňský kraj', lat: 49.7384, lon: 13.3736 },
	{ slug: 'karlovarsky-kraj', name: 'Karlovarský kraj', lat: 50.2327, lon: 12.8712 },
	{ slug: 'ustecky-kraj', name: 'Ústecký kraj', lat: 50.6607, lon: 14.0323 },
	{ slug: 'liberecky-kraj', name: 'Liberecký kraj', lat: 50.7663, lon: 15.0543 },
	{ slug: 'kralovehradecky-kraj', name: 'Královéhradecký kraj', lat: 50.2092, lon: 15.8328 },
	{ slug: 'pardubicky-kraj', name: 'Pardubický kraj', lat: 50.0343, lon: 15.7812 },
	{ slug: 'kraj-vysocina', name: 'Kraj Vysočina', lat: 49.3961, lon: 15.5912 },
	{ slug: 'jihomoravsky-kraj', name: 'Jihomoravský kraj', lat: 49.1951, lon: 16.6068 },
	{ slug: 'olomoucky-kraj', name: 'Olomoucký kraj', lat: 49.5938, lon: 17.2509 },
	{ slug: 'zlinsky-kraj', name: 'Zlínský kraj', lat: 49.2265, lon: 17.6707 },
	{ slug: 'moravskoslezsky-kraj', name: 'Moravskoslezský kraj', lat: 49.8209, lon: 18.2625 },
];

export interface PzrSearchQueryParams {
	readonly query?: string;
	readonly location?: string;
	readonly region?: string;
	readonly lat?: number;
	readonly lon?: number;
	readonly radiusKm?: number;
	readonly employmentTypes?: readonly PzrEmploymentType[];
	readonly educationLevel?: PzrEducationLevel;
	readonly salaryMin?: number | null;
	readonly salaryPeriod?: PzrSalaryPeriod;
	readonly sortBy?: PzrSortOrder;
	readonly start: number;
	readonly limit: number;
}

export interface PzrRawAtmoskop {
	readonly employer_satisfaction?: number | null;
	readonly number_of_reviews?: number | null;
	readonly stars?: number | null;
	readonly url?: string | null;
}

export interface PzrRawLocation {
	readonly place?: string | null;
	readonly 'place-detail'?: string | null;
	readonly label?: string | null;
	readonly coords?: readonly (string | number)[] | null;
	readonly distance?: number | string | null;
	readonly 'distance-str'?: string | null;
}

export interface PzrSearchAdvert {
	readonly id: string;
	readonly title: string;
	readonly company?: string | null;
	readonly 'personal-agency'?: boolean;
	readonly logo_list_url?: string | null;
	readonly salary?: string | null;
	readonly atmoskop?: PzrRawAtmoskop | null;
	readonly location?: PzrRawLocation | null;
	readonly valid?: boolean;
	readonly 'valid-start'?: number | null;
	readonly 'valid-end'?: number | null;
	readonly 'age-group'?: string | number | null;
	readonly 'age-group-str'?: string | null;
	readonly 'expiration-group'?: string | number | null;
	readonly 'expiration-group-str'?: string | null;
	readonly 'topped-pzr'?: boolean;
}

export interface PzrSearchResponse {
	readonly adverts: readonly PzrSearchAdvert[];
	readonly adverts_count: number;
	readonly numFound: number;
	readonly prettyUrl?: string;
}

export interface PzrRawRecruiter {
	readonly name?: string | null;
	readonly email?: string | null;
	readonly phone?: string | null;
	readonly initials?: string | null;
}

export interface PzrRawDescFields {
	readonly 'company-text'?: readonly (string | { readonly value?: string | null })[];
	readonly 'job-text'?: readonly { readonly value?: string | null }[];
	readonly 'job-properties'?: readonly {
		readonly label?: string | null;
		readonly value?: string | null;
	}[];
}

export interface PzrAdvertDetail {
	readonly id: string;
	readonly title?: string | null;
	readonly company?: string | null;
	readonly 'company-web'?: string | null;
	readonly logo_detail_url?: string | null;
	readonly salary?: string | null;
	readonly 'salary-detailed'?: string | null;
	readonly 'salary-info'?: string | null;
	readonly desc?: string | null;
	readonly desc_short?: string | null;
	readonly 'desc-fields'?: PzrRawDescFields | null;
	readonly location?: PzrRawLocation | null;
	readonly locations?: readonly PzrRawLocation[] | null;
	readonly atmoskop?: PzrRawAtmoskop | null;
	readonly valid?: boolean;
	readonly 'valid-start'?: number | null;
	readonly 'valid-end'?: number | null;
	readonly 'age-group-str'?: string | null;
	readonly 'expiration-group-str'?: string | null;
	readonly 'cv-required'?: boolean | null;
	readonly 'reply-method'?: string | null;
	readonly 'web-url'?: string | null;
	readonly recruiter?: PzrRawRecruiter | null;
}

export interface PzrAutocompleteSuggestion {
	readonly label?: string;
	readonly name?: string;
	readonly city?: string;
	readonly addressType?: string;
	readonly coords?: readonly [number | string, number | string];
	readonly lat?: number;
	readonly lon?: number;
}

export function extractAutocompleteCoords(
	suggestion: PzrAutocompleteSuggestion | null | undefined,
): { readonly lat: number; readonly lon: number } | null {
	if (!suggestion) return null;
	if (Array.isArray(suggestion.coords) && suggestion.coords.length >= 2) {
		const lat = Number(suggestion.coords[0]);
		const lon = Number(suggestion.coords[1]);
		if (Number.isFinite(lat) && Number.isFinite(lon)) {
			return { lat, lon };
		}
	}
	if (
		typeof suggestion.lat === 'number' &&
		typeof suggestion.lon === 'number' &&
		Number.isFinite(suggestion.lat) &&
		Number.isFinite(suggestion.lon)
	) {
		return { lat: suggestion.lat, lon: suggestion.lon };
	}
	return null;
}

export function parseCoordinateLocation(
	raw: string,
): { readonly lat: number; readonly lon: number } | null {
	const match =
		/^@?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*\d+(?:\.\d+)?z)?\s*$/i.exec(
			raw.trim(),
		);
	if (!match?.[1] || !match[2]) return null;
	const lat = Number.parseFloat(match[1]);
	const lon = Number.parseFloat(match[2]);
	if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
		return null;
	}
	return { lat, lon };
}

export interface PzrGisNavigatorParams {
	readonly lat: number;
	readonly lon: number;
	readonly radiusKm: number;
	readonly query?: string;
}

export interface PzrGisNavigatorResponse {
	readonly count?: number;
	readonly regions?: readonly unknown[];
}

export type ClassifiedPzrStartUrl =
	| { readonly kind: 'detail'; readonly jobId: string; readonly url: string }
	| { readonly kind: 'search-api'; readonly url: string }
	| {
			readonly kind: 'search-page';
			readonly url: string;
			readonly regionSlug: string | null;
			readonly query: string | null;
			readonly lat: number | null;
			readonly lon: number | null;
			readonly radiusKm: number | null;
	  };

export type PzrFetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface PzrHttpTransport {
	readonly fetchImpl?: PzrFetchFn;
	readonly dnsLookup?: DnsLookupFn;
	readonly maxResponseBytes?: number;
	readonly maxRetries?: number;
}

export function resolveCzechRegion(regionInput: string): PzrCzechRegion | null {
	const normalized = regionInput
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	if (!normalized) return null;

	return (
		PZR_CZECH_REGIONS.find((region) => {
			const nameSlug = region.name
				.toLowerCase()
				.normalize('NFD')
				.replace(/[\u0300-\u036f]/g, '')
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '');
			return (
				region.slug === normalized ||
				nameSlug === normalized ||
				region.slug.includes(normalized) ||
				nameSlug.includes(normalized)
			);
		}) ?? null
	);
}

export function buildPzrSearchUrl(params: PzrSearchQueryParams): string {
	if (!Number.isFinite(params.start) || params.start < 0 || params.start > PZR_MAX_OFFSET_CEILING) {
		throw new RangeError(
			`Práce za Rohem Pagination Offset Ceiling violated: start=${params.start} must be in 0..${PZR_MAX_OFFSET_CEILING}.`,
		);
	}
	const clampedLimit = Math.max(1, Math.min(50, Math.floor(params.limit)));
	const url = new URL('/backend-api/web/search/for_web', PZR_ORIGIN);
	url.searchParams.set('language', 'cs');
	url.searchParams.set('start', String(Math.floor(params.start)));
	url.searchParams.set('limit', String(clampedLimit));

	if (params.query?.trim()) {
		url.searchParams.set('keywords', params.query.trim());
	}
	const hasCoords = params.lat !== undefined && params.lon !== undefined;
	if (hasCoords) {
		url.searchParams.set('prettyUrl', `@${params.lat},${params.lon}`);
	} else if (params.location?.trim()) {
		const parsedCoords = parseCoordinateLocation(params.location);
		if (parsedCoords) {
			url.searchParams.set('prettyUrl', `@${parsedCoords.lat},${parsedCoords.lon}`);
		} else {
			const matchedRegion = resolveCzechRegion(params.location);
			if (matchedRegion) {
				url.searchParams.set('prettyUrl', `@${matchedRegion.lat},${matchedRegion.lon}`);
			} else {
				url.searchParams.set('prettyUrl', params.location.trim());
			}
		}
	} else if (params.region?.trim()) {
		const matchedRegion = resolveCzechRegion(params.region);
		if (matchedRegion) {
			url.searchParams.set('prettyUrl', `@${matchedRegion.lat},${matchedRegion.lon}`);
		} else {
			url.searchParams.set('prettyUrl', params.region.trim());
		}
	}
	if (
		params.radiusKm !== undefined &&
		(hasCoords || Boolean(params.location?.trim()) || Boolean(params.region?.trim()))
	) {
		url.searchParams.set('radius', String(Math.max(1, Math.min(100, Math.floor(params.radiusKm)))));
	}
	if (params.employmentTypes && params.employmentTypes.length > 0) {
		const codes = params.employmentTypes.map((type) => PZR_EMPLOYMENT_TYPE_CODES[type]);
		url.searchParams.set('employmentTypes', codes.join('|'));
	}
	if (params.educationLevel && params.educationLevel !== 'any') {
		url.searchParams.set('education', PZR_EDUCATION_CODES[params.educationLevel]);
	}
	if (params.salaryMin !== undefined && params.salaryMin !== null && params.salaryMin > 0) {
		url.searchParams.set('salary', String(Math.floor(params.salaryMin)));
		url.searchParams.set('salaryPeriod', PZR_SALARY_PERIOD_CODES[params.salaryPeriod ?? 'month']);
	}
	if (params.sortBy) {
		url.searchParams.set('sort', params.sortBy);
	}

	return url.toString();
}

export function buildPzrDetailUrl(jobId: string): string {
	const safeId = encodeURIComponent(jobId.trim());
	return `${PZR_ORIGIN}/backend-api/web/adverts/${safeId}?language=cs`;
}

export function buildPzrCanonicalJobUrl(jobId: string): string {
	return `${PZR_ORIGIN}/dl/jd/${encodeURIComponent(jobId.trim())}`;
}

export function buildPzrAutocompleteUrl(query: string): string {
	const url = new URL('/backend-api/web/address/autocomplete', PZR_ORIGIN);
	url.searchParams.set('language', 'cs');
	url.searchParams.set('text', query.trim());
	url.searchParams.set('limit', '3');
	return url.toString();
}

export function buildPzrGisNavigatorUrl(params: PzrGisNavigatorParams): string {
	const url = new URL('/backend-api/search/for_web_gis_navigator', PZR_ORIGIN);
	url.searchParams.set('language', 'cs');
	url.searchParams.set('prettyUrl', `@${params.lat},${params.lon}`);
	url.searchParams.set('radius', String(Math.max(1, Math.min(100, Math.floor(params.radiusKm)))));
	if (params.query?.trim()) {
		url.searchParams.set('keywords', params.query.trim());
	}
	return url.toString();
}

export function classifyPzrStartUrlEffect(
	rawUrl: string,
): Effect.Effect<ClassifiedPzrStartUrl, SecurityPolicyError> {
	return Effect.gen(function* () {
		const parsed = yield* assertSafeTargetUrlEffect(rawUrl, PZR_SECURITY_POLICY);
		const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

		const detailMatch = /^\/dl\/jd\/([^/]+)$/.exec(pathname);
		if (detailMatch?.[1]) {
			const jobId = decodeURIComponent(detailMatch[1]);
			return {
				kind: 'detail',
				jobId,
				url: buildPzrDetailUrl(jobId),
			};
		}

		const apiDetailMatch = /^\/backend-api\/web\/adverts\/([^/]+)$/.exec(pathname);
		if (apiDetailMatch?.[1]) {
			const jobId = decodeURIComponent(apiDetailMatch[1]);
			return {
				kind: 'detail',
				jobId,
				url: buildPzrDetailUrl(jobId),
			};
		}

		if (pathname === '/backend-api/web/search/for_web') {
			return {
				kind: 'search-api',
				url: parsed.toString(),
			};
		}

		if (pathname === '/nabidky' || pathname.startsWith('/nabidky/')) {
			const rawSegments = pathname.split('/').filter(Boolean).slice(1);
			const segments = rawSegments.map((seg) => {
				try {
					return decodeURIComponent(seg);
				} catch {
					return seg;
				}
			});

			let pathCoords: { readonly lat: number; readonly lon: number } | null = null;
			const nonCoordSegments: string[] = [];
			for (const seg of segments) {
				if (!pathCoords) {
					const parsedSegCoords = parseCoordinateLocation(seg);
					if (parsedSegCoords) {
						pathCoords = parsedSegCoords;
						continue;
					}
				}
				nonCoordSegments.push(seg);
			}

			const firstNonCoordSegment = nonCoordSegments[0] ?? null;
			const matchedRegion = firstNonCoordSegment ? resolveCzechRegion(firstNonCoordSegment) : null;
			const remainingSegments = matchedRegion ? nonCoordSegments.slice(1) : nonCoordSegments;

			const prettyUrlParam = parsed.searchParams.get('prettyUrl')?.trim() ?? '';
			const queryCoords =
				!pathCoords && prettyUrlParam ? parseCoordinateLocation(prettyUrlParam) : null;
			const queryRegion =
				!matchedRegion && !queryCoords && prettyUrlParam
					? resolveCzechRegion(prettyUrlParam)
					: null;

			const coords = pathCoords ?? queryCoords ?? null;
			const regionSlug = matchedRegion?.slug ?? queryRegion?.slug ?? null;

			const rawRadius = parsed.searchParams.get('radius');
			const parsedRadius = rawRadius !== null && rawRadius.trim() !== '' ? Number(rawRadius) : NaN;
			const radiusKm =
				Number.isFinite(parsedRadius) && parsedRadius > 0
					? Math.max(1, Math.min(100, Math.floor(parsedRadius)))
					: null;

			const querySegment = remainingSegments.join(' ').replace(/-/g, ' ').trim() || null;
			const query =
				parsed.searchParams.get('keywords')?.trim() ||
				parsed.searchParams.get('q')?.trim() ||
				querySegment;

			return {
				kind: 'search-page',
				url: parsed.toString(),
				regionSlug,
				query,
				lat: coords?.lat ?? null,
				lon: coords?.lon ?? null,
				radiusKm,
			};
		}

		return yield* Effect.fail(
			new SecurityPolicyError({
				url: rawUrl,
				reason: `Unsupported Práce za Rohem startUrl path "${pathname}".`,
				category: 'invalid-url',
			}),
		);
	});
}

export function compilePzrTargetUrls(input: PraceZaRohemActorInput): readonly string[] {
	const urls: string[] = [];

	for (const startUrl of input.startUrls) {
		urls.push(startUrl);
	}

	const queries = input.searchQueries.length > 0 ? input.searchQueries : [''];
	const locations = input.locations.length > 0 ? input.locations : [''];

	if (input.partitionByRegion) {
		for (const region of PZR_CZECH_REGIONS) {
			for (const query of queries) {
				urls.push(
					buildPzrSearchUrl({
						query: query || undefined,
						region: region.slug,
						lat: region.lat,
						lon: region.lon,
						radiusKm: input.radiusKm,
						employmentTypes: input.employmentTypes,
						educationLevel: input.educationLevel,
						salaryMin: input.salaryMin,
						salaryPeriod: input.salaryPeriod,
						sortBy: input.sortBy,
						start: 0,
						limit: input.pageLimit,
					}),
				);
			}
		}
		return Array.from(new Set(urls));
	}

	if (input.regions.length > 0) {
		for (const regionRaw of input.regions) {
			const resolved = resolveCzechRegion(regionRaw);
			for (const query of queries) {
				urls.push(
					buildPzrSearchUrl({
						query: query || undefined,
						region: resolved?.slug ?? regionRaw,
						lat: resolved?.lat,
						lon: resolved?.lon,
						radiusKm: input.radiusKm,
						employmentTypes: input.employmentTypes,
						educationLevel: input.educationLevel,
						salaryMin: input.salaryMin,
						salaryPeriod: input.salaryPeriod,
						sortBy: input.sortBy,
						start: 0,
						limit: input.pageLimit,
					}),
				);
			}
		}
		return Array.from(new Set(urls));
	}

	if (
		input.startUrls.length === 0 ||
		input.searchQueries.length > 0 ||
		input.locations.length > 0
	) {
		for (const query of queries) {
			for (const location of locations) {
				urls.push(
					buildPzrSearchUrl({
						query: query || undefined,
						location: location || undefined,
						radiusKm: location ? input.radiusKm : undefined,
						employmentTypes: input.employmentTypes,
						educationLevel: input.educationLevel,
						salaryMin: input.salaryMin,
						salaryPeriod: input.salaryPeriod,
						sortBy: input.sortBy,
						start: 0,
						limit: input.pageLimit,
					}),
				);
			}
		}
	}

	return Array.from(new Set(urls));
}

function fetchPzrJsonEffect<T>(
	initialUrl: string,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	T,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return Effect.gen(function* () {
		const rateLimiter = yield* FriendlyRateLimiter;
		const fetchFn: PzrFetchFn = transport.fetchImpl ?? ((url, init) => fetch(url, init));
		const maxResponseBytes = transport.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
		const maxRetries = transport.maxRetries ?? 2;

		let currentUrl = initialUrl;
		let redirectHops = 0;

		for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
			const parsed = yield* assertSafeTargetUrlEffect(currentUrl, PZR_SECURITY_POLICY);
			yield* assertSafeResolvedAddressEffect(parsed.toString(), {
				lookupImpl: transport.dnsLookup,
			});
			yield* rateLimiter.acquireSlot(parsed.hostname);

			const response = yield* Effect.tryPromise({
				try: () =>
					fetchFn(parsed.toString(), {
						method: 'GET',
						redirect: 'manual',
						headers: {
							Accept: 'application/json',
							'Accept-Language': 'cs-CZ,cs;q=0.9',
							'User-Agent': rateLimiter.userAgent,
						},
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
					PZR_SECURITY_POLICY,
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
						reason: `Práce za Rohem API returned HTTP ${response.status}.`,
					}),
				);
			}

			const bodyText = yield* readResponseTextWithLimitEffect(
				response,
				maxResponseBytes,
				parsed.toString(),
			);

			return yield* Effect.try({
				try: () => JSON.parse(bodyText) as T,
				catch: (cause) =>
					new ExtractionError({
						url: parsed.toString(),
						reason: `Failed to parse JSON response: ${cause instanceof Error ? cause.message : String(cause)}`,
					}),
			});
		}

		return yield* Effect.fail(
			new CrawlExecutionError({
				message: `Exhausted retries for ${initialUrl}.`,
			}),
		);
	});
}

export function fetchPzrSearchPageByUrlEffect(
	url: string,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	PzrSearchResponse,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return fetchPzrJsonEffect<PzrSearchResponse>(url, transport);
}

export function fetchPzrSearchPageEffect(
	params: PzrSearchQueryParams,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	PzrSearchResponse,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return Effect.gen(function* () {
		const url = yield* Effect.try({
			try: () => buildPzrSearchUrl(params),
			catch: (cause) =>
				new CrawlExecutionError({
					message: cause instanceof Error ? cause.message : String(cause),
					cause,
				}),
		});
		return yield* fetchPzrJsonEffect<PzrSearchResponse>(url, transport);
	});
}

export function fetchPzrAdvertDetailEffect(
	jobId: string,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	PzrAdvertDetail,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return fetchPzrJsonEffect<PzrAdvertDetail>(buildPzrDetailUrl(jobId), transport);
}

export function fetchPzrAutocompleteEffect(
	query: string,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	readonly PzrAutocompleteSuggestion[],
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return fetchPzrJsonEffect<readonly PzrAutocompleteSuggestion[]>(
		buildPzrAutocompleteUrl(query),
		transport,
	);
}

export function fetchPzrGisNavigatorEffect(
	params: PzrGisNavigatorParams,
	transport: PzrHttpTransport = {},
): Effect.Effect<
	PzrGisNavigatorResponse,
	SecurityPolicyError | RateLimitError | ExtractionError | CrawlExecutionError,
	FriendlyRateLimiter
> {
	return fetchPzrJsonEffect<PzrGisNavigatorResponse>(buildPzrGisNavigatorUrl(params), transport);
}
