import type {
	EducationLevel,
	EmploymentType,
	JobsCzActorInput,
	NormalizedJobRecord,
	ResolvedLanguage,
	WorkMode,
} from './contracts.ts';
import { isJobsCzHost } from './security.ts';

export interface CompiledTargetUrl {
	readonly url: string;
	readonly kind: 'search' | 'detail';
	readonly languageMutation: ResolvedLanguage;
	readonly query?: string;
	readonly location?: string;
}

export interface LanguageExecutionPlan {
	readonly primary: ResolvedLanguage;
	readonly alternate: ResolvedLanguage;
	readonly allowFallback: boolean;
}

export interface ClassifiedSearchParams {
	readonly keywords: readonly string[];
	readonly workAreaIds: readonly string[];
	readonly professionIds: readonly string[];
}

export interface ClassifiedUrl {
	readonly kind: 'search' | 'detail' | 'external';
	readonly languageMutation: ResolvedLanguage;
	readonly jobId: string | null;
	readonly isBetaHost?: boolean;
	readonly searchParams?: ClassifiedSearchParams;
}

const LOCATION_SLUGS_CS: Record<string, string> = {
	praha: 'praha',
	prague: 'praha',
	brno: 'brno',
	ostrava: 'ostrava',
	plzen: 'plzen',
	pilsen: 'plzen',
	liberec: 'liberec',
	olomouc: 'olomouc',
	'ceske budejovice': 'ceske-budejovice',
	'hradec kralove': 'hradec-kralove',
	pardubice: 'pardubice',
	zlin: 'zlin',
	'usti nad labem': 'usti-nad-labem',
	'karlovy vary': 'karlovy-vary',
	jihlava: 'jihlava',
};

const EMPLOYMENT_QUERY_MAP: Record<EmploymentType, string> = {
	'full-time': 'full-time',
	'part-time': 'part-time',
	contractor: 'ico',
	internship: 'internship',
	temporary: 'brigada',
};

const EDUCATION_RANK: Record<EducationLevel, number> = {
	any: 0,
	elementary: 1,
	vocational: 2,
	secondary: 3,
	'high-school': 3,
	university: 4,
};

export function slugifyCzechTerm(term: string): string {
	return term
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

function hasStructuredSearchFilters(input: JobsCzActorInput): boolean {
	return (
		input.searchQueries.length > 0 ||
		input.locations.length > 0 ||
		input.categories.length > 0 ||
		input.employer.length > 0
	);
}

function extractArrayQueryParam(
	searchParams: URLSearchParams,
	names: readonly string[],
): readonly string[] {
	const values: string[] = [];
	for (const [key, value] of searchParams.entries()) {
		const baseKey = key.replace(/\[\d*\]$/, '');
		if (names.includes(baseKey)) {
			const trimmed = value.trim();
			if (trimmed) values.push(trimmed);
		}
	}
	return values;
}

export function resolveLanguagePlan(input: JobsCzActorInput): LanguageExecutionPlan {
	const hasScopedPath = input.locations.length > 0 || input.categories.length > 0;
	const hasStructured = hasStructuredSearchFilters(input);
	// Explicit startUrls without structured query/location/category/employer filters must not
	// silently fall back to an unfiltered alternate-language search.
	const allowFallback =
		input.fallbackToAlternateLanguage && (input.startUrls.length === 0 || hasStructured);

	if (input.languageMutation === 'cs') {
		return {
			primary: 'cs',
			alternate: 'en',
			allowFallback,
		};
	}

	if (input.languageMutation === 'en') {
		return {
			primary: 'en',
			alternate: 'cs',
			// Scoped EN queries compile to /prace/<cs-slug>/?lang=en, which returns identical IDs to CS /prace/<cs-slug>/.
			allowFallback: allowFallback && !hasScopedPath,
		};
	}

	if (!hasStructured && input.startUrls.length > 0) {
		const classifiedStarts = input.startUrls
			.map((rawUrl) => classifyJobsCzUrl(rawUrl))
			.filter((classified) => classified.kind !== 'external');
		const primary: ResolvedLanguage =
			classifiedStarts.length > 0 &&
			classifiedStarts.every((classified) => classified.languageMutation === 'en')
				? 'en'
				: 'cs';
		return {
			primary,
			alternate: primary === 'cs' ? 'en' : 'cs',
			allowFallback,
		};
	}

	// Both explicit 'cs' and 'auto' default primary to 'cs' (/prace/<cs-city-slug>/)
	// so English IT keywords/locations receive the full catalog rather than /en/'s smaller subset.
	return {
		primary: 'cs',
		alternate: 'en',
		allowFallback,
	};
}

export function classifyJobsCzUrl(rawUrl: string): ClassifiedUrl {
	if (!isJobsCzHost(rawUrl)) {
		return { kind: 'external', languageMutation: 'cs', jobId: null };
	}

	const parsed = new URL(rawUrl);
	const hostname = parsed.hostname.toLowerCase();
	const isBetaHost = hostname === 'beta.jobs.cz';
	const pathname = parsed.pathname.toLowerCase();
	const langParam = parsed.searchParams.get('lang')?.toLowerCase();
	const languageMutation: ResolvedLanguage =
		pathname.startsWith('/en/') ||
		pathname === '/en' ||
		langParam === 'en' ||
		pathname.includes('/vacancy-detail')
			? 'en'
			: 'cs';

	const rpdMatch = /\/rpd\/(\d+)/.exec(pathname);
	if (rpdMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: rpdMatch[1],
			isBetaHost,
		};
	}

	const pdMatch = /\/pd\/(\d+)/.exec(pathname);
	if (pdMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: pdMatch[1],
			isBetaHost,
		};
	}

	const fpMatch = /\/fp\/[^/]+\/(\d+)/.exec(pathname);
	if (fpMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: fpMatch[1],
			isBetaHost,
		};
	}

	const nabidkaMatch = /\/nabidka\/([0-9a-f-]{8,64})/i.exec(pathname);
	if (nabidkaMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: nabidkaMatch[1],
			isBetaHost,
		};
	}

	const betaEnDetailMatch = /\/en\/(?:work|company-profile\/[^/]+\/job)\/([0-9a-f-]{8,64})/i.exec(
		pathname,
	);
	if (betaEnDetailMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: betaEnDetailMatch[1],
			isBetaHost,
		};
	}

	const queryId = parsed.searchParams.get('id');
	if (
		queryId &&
		/^\d{5,14}$/.test(queryId) &&
		(pathname.includes('detail-pozice') ||
			pathname.includes('vacancy-detail') ||
			parsed.searchParams.get('r') === 'detail')
	) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: queryId,
			isBetaHost,
		};
	}

	return {
		kind: 'search',
		languageMutation,
		jobId: null,
		isBetaHost,
		searchParams: {
			keywords: extractArrayQueryParam(parsed.searchParams, ['keywords', 'q']),
			workAreaIds: extractArrayQueryParam(parsed.searchParams, ['workAreaIds']),
			professionIds: extractArrayQueryParam(parsed.searchParams, ['professionIds']),
		},
	};
}

const TRACKING_QUERY_PARAMS = new Set([
	'searchid',
	'rps',
	'impressionid',
	'utm_source',
	'utm_medium',
	'utm_campaign',
	'utm_content',
	'utm_term',
	'fbclid',
	'gclid',
	'reportid',
	'ep',
]);

export function stripTrackingParams(rawUrl: string): string {
	try {
		const parsed = new URL(rawUrl);
		const keysToDelete: string[] = [];
		for (const key of parsed.searchParams.keys()) {
			if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
				keysToDelete.push(key);
			}
		}
		for (const key of keysToDelete) {
			parsed.searchParams.delete(key);
		}
		return parsed.toString();
	} catch {
		return rawUrl;
	}
}

function mapDateFacet(days: number): string | null {
	if (days <= 0) return null;
	if (days <= 1) return '24h';
	if (days <= 3) return '3d';
	if (days <= 7) return '7d';
	if (days <= 14) return '14d';
	if (days <= 30) return '30d';
	return null;
}

function buildSingleSearchUrl(
	input: JobsCzActorInput,
	language: ResolvedLanguage,
	query?: string,
	location?: string,
	category?: string,
): string {
	let locationSlug = '';
	if (location) {
		const normalizedLoc = slugifyCzechTerm(location).replace(/-/g, ' ');
		locationSlug = LOCATION_SLUGS_CS[normalizedLoc] ?? slugifyCzechTerm(location);
	}

	const categorySlug = category ? slugifyCzechTerm(category) : '';
	const hasScopedPath = Boolean(locationSlug || categorySlug);
	const useEnglishPortal = language === 'en' && !hasScopedPath;

	const pathSegments = [useEnglishPortal ? '/en' : '/prace'];
	if (locationSlug) pathSegments.push(locationSlug);
	if (categorySlug) pathSegments.push(categorySlug);

	const url = new URL(`https://www.jobs.cz${pathSegments.join('/')}/`);

	if (language === 'en' && !useEnglishPortal) {
		url.searchParams.set('lang', 'en');
	}

	if (query) {
		url.searchParams.append('q[]', query);
	}

	if (location && input.radiusKm > 0) {
		url.searchParams.set('locality[radius]', String(input.radiusKm));
	}

	if (input.salaryMin !== null && input.salaryMin > 0) {
		url.searchParams.set('salary', String(Math.round(input.salaryMin)));
	}

	for (const emp of input.employmentTypes) {
		url.searchParams.append('employment[]', EMPLOYMENT_QUERY_MAP[emp]);
	}

	if (input.workModes.length === 1) {
		if (input.workModes[0] === 'remote') {
			url.searchParams.set('arrangement', 'work-mostly-from-home');
		} else if (input.workModes[0] === 'hybrid') {
			url.searchParams.set('arrangement', 'partial-work-from-home');
		}
	}

	if (input.educationLevel !== 'any') {
		url.searchParams.set('education', input.educationLevel);
	}

	for (const lang of input.requiredLanguages) {
		url.searchParams.append('language[]', slugifyCzechTerm(lang));
	}

	if (input.employer) {
		url.searchParams.set('company', input.employer);
	}

	const dateToken = mapDateFacet(input.publishedWithinDays);
	if (dateToken) {
		url.searchParams.set('date', dateToken);
	}

	if (input.sortBy !== 'relevance') {
		url.searchParams.set('sort', input.sortBy);
	}

	return url.toString();
}

export function buildSearchUrls(
	input: JobsCzActorInput,
	languageOverride?: ResolvedLanguage,
): readonly CompiledTargetUrl[] {
	const results: CompiledTargetUrl[] = [];
	const seen = new Set<string>();
	const plan = resolveLanguagePlan(input);
	const language = languageOverride ?? plan.primary;

	const pushUnique = (target: CompiledTargetUrl) => {
		if (seen.has(target.url)) return;
		seen.add(target.url);
		results.push(target);
	};

	const hasStructured = hasStructuredSearchFilters(input);

	if (!languageOverride) {
		for (const rawUrl of input.startUrls) {
			const classified = classifyJobsCzUrl(rawUrl);
			if (classified.kind !== 'external') {
				const queryHint = classified.searchParams?.keywords.join(' ').trim();
				pushUnique({
					url: rawUrl,
					kind: classified.kind,
					languageMutation: classified.languageMutation,
					...(queryHint ? { query: queryHint } : {}),
				});
			}
		}
	}

	// Never synthesize a site-wide fallback URL when the user supplied explicit startUrls with no structured filters
	if (!hasStructured && input.startUrls.length > 0) {
		return results;
	}

	const queries: readonly (string | undefined)[] =
		input.searchQueries.length > 0 ? input.searchQueries : [undefined];
	const locations: readonly (string | undefined)[] =
		input.locations.length > 0 ? input.locations : [undefined];
	const categories: readonly (string | undefined)[] =
		input.categories.length > 0 ? input.categories : [undefined];

	if (hasStructured || (input.startUrls.length === 0 && results.length === 0)) {
		for (const query of queries) {
			for (const location of locations) {
				for (const category of categories) {
					const compiled = buildSingleSearchUrl(input, language, query, location, category);
					pushUnique({
						url: compiled,
						kind: 'search',
						languageMutation: language,
						query,
						location,
					});
				}
			}
		}
	}

	return results;
}

export function buildNextPageUrl(currentUrl: string, nextPage: number): string {
	const parsed = new URL(currentUrl);
	parsed.searchParams.set('page', String(nextPage));
	return parsed.toString();
}

function normalizeMonthlyCzk(record: NormalizedJobRecord): number | null {
	const base = record.salaryMax ?? record.salaryMin;
	if (base === null) return null;

	const currencyFactor =
		record.salaryCurrency === 'EUR' ? 25 : record.salaryCurrency === 'USD' ? 23 : 1;
	const periodFactor =
		record.salaryPeriod === 'hour'
			? 168
			: record.salaryPeriod === 'day'
				? 21
				: record.salaryPeriod === 'year'
					? 1 / 12
					: 1;

	return Math.round(base * currencyFactor * periodFactor);
}

export function matchesFacetFilters(
	record: NormalizedJobRecord,
	input: JobsCzActorInput,
	nowMs: number = Date.now(),
): { readonly matched: boolean; readonly reason?: string } {
	if (input.salaryMin !== null && input.salaryMin > 0) {
		const monthlyCzk = normalizeMonthlyCzk(record);
		if (monthlyCzk !== null && monthlyCzk < input.salaryMin) {
			return {
				matched: false,
				reason: `Salary ${monthlyCzk} CZK below minimum ${input.salaryMin} CZK`,
			};
		}
	}

	if (input.workModes.length > 0 && !input.workModes.includes(record.workMode)) {
		return {
			matched: false,
			reason: `Work mode "${record.workMode}" not in requested modes`,
		};
	}

	if (
		input.employmentTypes.length > 0 &&
		record.employmentTypes.length > 0 &&
		!record.employmentTypes.some((type) => input.employmentTypes.includes(type))
	) {
		return {
			matched: false,
			reason: 'Employment type did not match requested filter',
		};
	}

	if (input.educationLevel !== 'any' && record.requiredEducation !== null) {
		if (EDUCATION_RANK[record.requiredEducation] > EDUCATION_RANK[input.educationLevel]) {
			return {
				matched: false,
				reason: `Required education "${record.requiredEducation}" exceeds requested threshold`,
			};
		}
	}

	if (input.requiredLanguages.length > 0 && record.requiredLanguages.length > 0) {
		const normalizedRecLangs = record.requiredLanguages.map((l) => slugifyCzechTerm(l));
		const allFound = input.requiredLanguages.every((req) =>
			normalizedRecLangs.some((rec) => rec.includes(slugifyCzechTerm(req))),
		);
		if (!allFound) {
			return {
				matched: false,
				reason: 'Required language filter did not match',
			};
		}
	}

	if (input.employer) {
		const needle = slugifyCzechTerm(input.employer);
		if (!slugifyCzechTerm(record.company).includes(needle)) {
			return {
				matched: false,
				reason: `Employer "${record.company}" did not match "${input.employer}"`,
			};
		}
	}

	if (input.publishedWithinDays > 0) {
		const timestamps = [record.publishedAt, record.updatedAt]
			.map((v) => (v ? Date.parse(v) : Number.NaN))
			.filter((ms) => !Number.isNaN(ms));
		if (timestamps.length > 0) {
			const freshestMs = Math.max(...timestamps);
			const cutoffMs = nowMs - input.publishedWithinDays * 86_400_000;
			if (freshestMs < cutoffMs) {
				return {
					matched: false,
					reason: `Published ${record.publishedAt ?? record.updatedAt} outside ${input.publishedWithinDays}-day window`,
				};
			}
		}
	}

	return { matched: true };
}

export function normalizeWorkModeFilterLabel(mode: WorkMode): string {
	switch (mode) {
		case 'remote':
			return 'Full Remote';
		case 'hybrid':
			return 'Hybrid';
		case 'on-site':
		default:
			return 'On-site';
	}
}
