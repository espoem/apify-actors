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

export interface ClassifiedUrl {
	readonly kind: 'search' | 'detail' | 'external';
	readonly languageMutation: ResolvedLanguage;
	readonly jobId: string | null;
}

const ENGLISH_QUERY_HINTS = [
	'engineer',
	'developer',
	'manager',
	'remote',
	'english',
	'architect',
	'product',
	'analyst',
	'scientist',
	'lead',
	'frontend',
	'backend',
	'fullstack',
	'devops',
];

const CZECH_QUERY_HINTS = [
	'vývojář',
	'vyvojar',
	'programátor',
	'programator',
	'účetní',
	'ucetni',
	'obchodní',
	'řidič',
	'skladník',
	'projektový',
	'zdravotní',
	'mzdová',
];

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

const LOCATION_SLUGS_EN: Record<string, string> = {
	praha: 'prague',
	prague: 'prague',
	brno: 'brno',
	ostrava: 'ostrava',
	plzen: 'pilsen',
	pilsen: 'pilsen',
	liberec: 'liberec',
	olomouc: 'olomouc',
	'ceske budejovice': 'ceske-budejovice',
	'hradec kralove': 'hradec-kralove',
	pardubice: 'pardubice',
	zlin: 'zlin',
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

export function resolveLanguagePlan(input: JobsCzActorInput): LanguageExecutionPlan {
	if (input.languageMutation === 'cs') {
		return {
			primary: 'cs',
			alternate: 'en',
			allowFallback: input.fallbackToAlternateLanguage,
		};
	}

	if (input.languageMutation === 'en') {
		return {
			primary: 'en',
			alternate: 'cs',
			allowFallback: input.fallbackToAlternateLanguage,
		};
	}

	const combined = [...input.searchQueries, ...input.locations, ...input.requiredLanguages]
		.join(' ')
		.toLowerCase();

	const hasCzechChars = /[áčďéěíňóřšťúůýž]/.test(combined);
	const czechScore =
		(hasCzechChars ? 2 : 0) + CZECH_QUERY_HINTS.filter((hint) => combined.includes(hint)).length;
	const englishScore =
		ENGLISH_QUERY_HINTS.filter((hint) => combined.includes(hint)).length +
		(input.locations.some((loc) => loc.toLowerCase() === 'prague') ? 1 : 0);

	const primary: ResolvedLanguage = englishScore > czechScore && !hasCzechChars ? 'en' : 'cs';
	return {
		primary,
		alternate: primary === 'cs' ? 'en' : 'cs',
		allowFallback: input.fallbackToAlternateLanguage,
	};
}

export function classifyJobsCzUrl(rawUrl: string): ClassifiedUrl {
	if (!isJobsCzHost(rawUrl)) {
		return { kind: 'external', languageMutation: 'cs', jobId: null };
	}

	const parsed = new URL(rawUrl);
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
		};
	}

	const fpMatch = /\/fp\/[^/]+\/(\d+)/.exec(pathname);
	if (fpMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: fpMatch[1],
		};
	}

	const nabidkaMatch = /\/nabidka\/([0-9a-f-]{8,64})/i.exec(pathname);
	if (nabidkaMatch) {
		return {
			kind: 'detail',
			languageMutation,
			jobId: nabidkaMatch[1],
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
		};
	}

	return {
		kind: 'search',
		languageMutation,
		jobId: null,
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
	const basePath = language === 'en' ? '/en/jobs' : '/prace';
	const pathSegments = [basePath];

	if (location) {
		const normalizedLoc = slugifyCzechTerm(location).replace(/-/g, ' ');
		const slugMap = language === 'en' ? LOCATION_SLUGS_EN : LOCATION_SLUGS_CS;
		const slug = slugMap[normalizedLoc] ?? slugifyCzechTerm(location);
		if (slug) pathSegments.push(slug);
	}

	if (category) {
		const categorySlug = slugifyCzechTerm(category);
		if (categorySlug) pathSegments.push(categorySlug);
	}

	if (input.workModes.length === 1 && input.workModes[0] === 'remote') {
		pathSegments.push(language === 'en' ? 'remote' : 'z-domova');
	}

	const url = new URL(`https://www.jobs.cz${pathSegments.join('/')}/`);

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

	if (input.workModes.includes('remote')) {
		url.searchParams.set('work-mode', 'remote');
	} else if (input.workModes.includes('hybrid')) {
		url.searchParams.set('work-mode', 'hybrid');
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

	if (!languageOverride) {
		for (const rawUrl of input.startUrls) {
			const classified = classifyJobsCzUrl(rawUrl);
			if (classified.kind !== 'external') {
				pushUnique({
					url: rawUrl,
					kind: classified.kind,
					languageMutation: classified.languageMutation,
				});
			}
		}
	}

	const queries: readonly (string | undefined)[] =
		input.searchQueries.length > 0 ? input.searchQueries : [undefined];
	const locations: readonly (string | undefined)[] =
		input.locations.length > 0 ? input.locations : [undefined];
	const categories: readonly (string | undefined)[] =
		input.categories.length > 0 ? input.categories : [undefined];

	if (
		input.searchQueries.length > 0 ||
		input.locations.length > 0 ||
		input.categories.length > 0 ||
		input.employer.length > 0 ||
		results.length === 0
	) {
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
