import { Effect, Schema } from 'effect';
import { InputValidationError } from './errors.ts';

export const LanguageMutationSchema = Schema.Literals(['auto', 'cs', 'en']);
export type LanguageMutation = typeof LanguageMutationSchema.Type;

export const ResolvedLanguageSchema = Schema.Literals(['cs', 'en']);
export type ResolvedLanguage = typeof ResolvedLanguageSchema.Type;

export const EmploymentTypeSchema = Schema.Literals([
	'full-time',
	'part-time',
	'contractor',
	'internship',
	'temporary',
]);
export type EmploymentType = typeof EmploymentTypeSchema.Type;

export const WorkModeSchema = Schema.Literals(['on-site', 'hybrid', 'remote']);
export type WorkMode = typeof WorkModeSchema.Type;

export const EducationLevelSchema = Schema.Literals([
	'any',
	'elementary',
	'secondary',
	'high-school',
	'vocational',
	'university',
]);
export type EducationLevel = typeof EducationLevelSchema.Type;

export const SalaryCurrencySchema = Schema.Literals(['CZK', 'EUR', 'USD']);
export type SalaryCurrency = typeof SalaryCurrencySchema.Type;

export const SalaryPeriodSchema = Schema.Literals(['month', 'hour', 'year', 'day']);
export type SalaryPeriod = typeof SalaryPeriodSchema.Type;

export const SortOrderSchema = Schema.Literals(['relevance', 'date', 'salary']);
export type SortOrder = typeof SortOrderSchema.Type;

export const SourceTemplateSchema = Schema.Literals([
	'json-ld',
	'jobs-standard',
	'branded-microsite',
	'external-ats',
]);
export type SourceTemplate = typeof SourceTemplateSchema.Type;

export const StartUrlInputSchema = Schema.Union([
	Schema.String,
	Schema.Struct({
		url: Schema.String,
	}),
]);

export const ProxyConfigurationInputSchema = Schema.Struct({
	useApifyProxy: Schema.optional(Schema.Boolean),
	apifyProxyGroups: Schema.optional(Schema.Array(Schema.String)),
	apifyProxyCountry: Schema.optional(Schema.String),
	proxyUrls: Schema.optional(Schema.Array(Schema.String)),
});

export const RawActorInputSchema = Schema.Struct({
	startUrls: Schema.optional(Schema.Array(StartUrlInputSchema)),
	searchQueries: Schema.optional(Schema.Array(Schema.String)),
	locations: Schema.optional(Schema.Array(Schema.String)),
	radiusKm: Schema.optional(Schema.Number),
	languageMutation: Schema.optional(LanguageMutationSchema),
	fallbackToAlternateLanguage: Schema.optional(Schema.Boolean),
	categories: Schema.optional(Schema.Array(Schema.String)),
	employmentTypes: Schema.optional(Schema.Array(EmploymentTypeSchema)),
	workModes: Schema.optional(Schema.Array(WorkModeSchema)),
	salaryMin: Schema.optional(Schema.NullOr(Schema.Number)),
	salaryCurrency: Schema.optional(SalaryCurrencySchema),
	educationLevel: Schema.optional(EducationLevelSchema),
	requiredLanguages: Schema.optional(Schema.Array(Schema.String)),
	employer: Schema.optional(Schema.String),
	publishedWithinDays: Schema.optional(Schema.Number),
	sortBy: Schema.optional(SortOrderSchema),
	maxItems: Schema.optional(Schema.Number),
	maxPagesPerSearch: Schema.optional(Schema.Number),
	deduplicateAcrossRuns: Schema.optional(Schema.Boolean),
	deduplicationStoreName: Schema.optional(Schema.String),
	followExternalAts: Schema.optional(Schema.Boolean),
	extractContacts: Schema.optional(Schema.Boolean),
	maxConcurrency: Schema.optional(Schema.Number),
	requestDelayMs: Schema.optional(Schema.Number),
	enablePayPerEvent: Schema.optional(Schema.Boolean),
	proxyConfiguration: Schema.optional(ProxyConfigurationInputSchema),
});

export type RawActorInput = typeof RawActorInputSchema.Type;

export interface JobsCzActorInput {
	readonly startUrls: readonly string[];
	readonly searchQueries: readonly string[];
	readonly locations: readonly string[];
	readonly radiusKm: number;
	readonly languageMutation: LanguageMutation;
	readonly fallbackToAlternateLanguage: boolean;
	readonly categories: readonly string[];
	readonly employmentTypes: readonly EmploymentType[];
	readonly workModes: readonly WorkMode[];
	readonly salaryMin: number | null;
	readonly salaryCurrency: SalaryCurrency;
	readonly educationLevel: EducationLevel;
	readonly requiredLanguages: readonly string[];
	readonly employer: string;
	readonly publishedWithinDays: number;
	readonly sortBy: SortOrder;
	readonly maxItems: number;
	readonly maxPagesPerSearch: number;
	readonly deduplicateAcrossRuns: boolean;
	readonly deduplicationStoreName: string;
	readonly followExternalAts: boolean;
	readonly extractContacts: boolean;
	readonly maxConcurrency: number;
	readonly requestDelayMs: number;
	readonly enablePayPerEvent: boolean;
	readonly proxyConfiguration: {
		readonly useApifyProxy: boolean;
		readonly apifyProxyGroups?: readonly string[];
		readonly apifyProxyCountry?: string;
		readonly proxyUrls?: readonly string[];
	};
}

export interface NormalizedJobRecord {
	readonly jobId: string;
	readonly url: string;
	readonly canonicalUrl: string;
	readonly applyUrl: string;
	readonly languageMutation: ResolvedLanguage;
	readonly sourceTemplate: SourceTemplate;
	readonly isExternalAts: boolean;
	readonly title: string;
	readonly company: string;
	readonly companyUrl: string | null;
	readonly location: string;
	readonly localityRegion: string | null;
	readonly latitude: number | null;
	readonly longitude: number | null;
	readonly workMode: WorkMode;
	readonly employmentTypes: readonly EmploymentType[];
	readonly categories: readonly string[];
	readonly salaryRaw: string | null;
	readonly salaryMin: number | null;
	readonly salaryMax: number | null;
	readonly salaryCurrency: SalaryCurrency | null;
	readonly salaryPeriod: SalaryPeriod | null;
	readonly benefits: readonly string[];
	readonly requiredEducation: EducationLevel | null;
	readonly requiredLanguages: readonly string[];
	readonly descriptionText: string;
	readonly contactName: string | null;
	readonly contactEmails: readonly string[];
	readonly contactPhones: readonly string[];
	readonly publishedAt: string | null;
	readonly updatedAt: string | null;
	readonly publishedRelativeRaw: string | null;
	readonly validThrough: string | null;
	readonly status: 'active' | 'expired';
	readonly scrapedAt: string;
}

export interface PpeChargeLedger {
	readonly enabled: boolean;
	readonly limitReached: boolean;
	readonly events: Readonly<Record<string, number>>;
	readonly totalEvents: number;
}

export interface RunTelemetrySummary {
	readonly runId: string;
	readonly mode: 'fixture' | 'live';
	readonly startedAt: string;
	readonly finishedAt: string;
	readonly durationMs: number;
	readonly pagesCrawled: number;
	readonly jobsDiscovered: number;
	readonly jobsExtracted: number;
	readonly jobsDeduplicated: number;
	readonly jobsFilteredOut: number;
	readonly filteredOutBreakdown?: Readonly<Record<string, number>>;
	readonly externalAtsVisited: number;
	readonly contactsFound: number;
	readonly rateLimitEvents: number;
	readonly securityBlockedUrls: number;
	readonly fallbackLanguageTriggered: boolean;
	readonly languageBreakdown: Readonly<Record<ResolvedLanguage, number>>;
	readonly templateBreakdown: Readonly<Record<SourceTemplate, number>>;
	readonly ppeCharges: PpeChargeLedger;
	readonly warnings: readonly string[];
}

export interface ScrapeResult {
	readonly input: JobsCzActorInput;
	readonly compiledUrls: readonly string[];
	readonly records: readonly NormalizedJobRecord[];
	readonly telemetry: RunTelemetrySummary;
}

export const DEFAULT_ACTOR_INPUT: JobsCzActorInput = {
	startUrls: [],
	searchQueries: ['TypeScript'],
	locations: ['Praha'],
	radiusKm: 20,
	languageMutation: 'auto',
	fallbackToAlternateLanguage: true,
	categories: [],
	employmentTypes: [],
	workModes: [],
	salaryMin: null,
	salaryCurrency: 'CZK',
	educationLevel: 'any',
	requiredLanguages: [],
	employer: '',
	publishedWithinDays: 14,
	sortBy: 'date',
	maxItems: 50,
	maxPagesPerSearch: 5,
	deduplicateAcrossRuns: false,
	deduplicationStoreName: 'jobs-cz-seen-ids',
	followExternalAts: true,
	extractContacts: true,
	maxConcurrency: 3,
	requestDelayMs: 600,
	enablePayPerEvent: true,
	proxyConfiguration: {
		useApifyProxy: false,
	},
};

function cleanStringList(
	items: readonly string[] | undefined,
	maxCount: number,
	splitDelimiters: boolean = false,
): readonly string[] {
	if (!items) return [];
	const seen = new Set<string>();
	const result: string[] = [];
	for (const raw of items) {
		const parts = splitDelimiters ? raw.split(/[,;]+/) : [raw];
		for (const part of parts) {
			const trimmed = part.trim();
			if (!trimmed || trimmed.length > 160) continue;
			const key = trimmed.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			result.push(trimmed);
			if (result.length >= maxCount) return result;
		}
	}
	return result;
}

export function parseActorInputEffect(
	raw: unknown,
): Effect.Effect<JobsCzActorInput, InputValidationError> {
	return Effect.gen(function* () {
		if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
			return yield* Effect.fail(
				new InputValidationError({
					message: 'Actor input must be a JSON object.',
					issues: ['Expected plain object for Actor input.'],
				}),
			);
		}

		const candidate = raw ?? {};
		const decoded = yield* Effect.try({
			try: () => Schema.decodeUnknownSync(RawActorInputSchema)(candidate),
			catch: (err) =>
				new InputValidationError({
					message: 'Actor input failed schema validation.',
					issues: [err instanceof Error ? err.message : String(err)],
				}),
		});

		const issues: string[] = [];

		const startUrls = (decoded.startUrls ?? [])
			.map((entry) => (typeof entry === 'string' ? entry.trim() : entry.url.trim()))
			.filter((u) => u.length > 0);

		const searchQueries = cleanStringList(decoded.searchQueries, 25, true);
		const locations = cleanStringList(decoded.locations, 20, true);
		const categories = cleanStringList(decoded.categories, 15, false);
		const requiredLanguages = cleanStringList(decoded.requiredLanguages, 10, true);
		const employer = (decoded.employer ?? '').trim();

		const radiusKm = decoded.radiusKm ?? DEFAULT_ACTOR_INPUT.radiusKm;
		if (!Number.isInteger(radiusKm) || radiusKm < 0 || radiusKm > 100) {
			issues.push('radiusKm must be an integer between 0 and 100.');
		}

		const salaryMin = decoded.salaryMin ?? null;
		if (
			salaryMin !== null &&
			(!Number.isFinite(salaryMin) || salaryMin < 0 || salaryMin > 1_000_000)
		) {
			issues.push('salaryMin must be between 0 and 1,000,000.');
		}

		const publishedWithinDays =
			decoded.publishedWithinDays ?? DEFAULT_ACTOR_INPUT.publishedWithinDays;
		if (
			!Number.isInteger(publishedWithinDays) ||
			publishedWithinDays < 0 ||
			publishedWithinDays > 365
		) {
			issues.push('publishedWithinDays must be an integer between 0 and 365.');
		}

		const maxItems = decoded.maxItems ?? DEFAULT_ACTOR_INPUT.maxItems;
		if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 5000) {
			issues.push('maxItems must be an integer between 1 and 5000.');
		}

		const maxPagesPerSearch = decoded.maxPagesPerSearch ?? DEFAULT_ACTOR_INPUT.maxPagesPerSearch;
		if (!Number.isInteger(maxPagesPerSearch) || maxPagesPerSearch < 1 || maxPagesPerSearch > 100) {
			issues.push('maxPagesPerSearch must be an integer between 1 and 100.');
		}

		const maxConcurrency = decoded.maxConcurrency ?? DEFAULT_ACTOR_INPUT.maxConcurrency;
		if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 10) {
			issues.push('maxConcurrency must be an integer between 1 and 10 for friendly rate limiting.');
		}

		const requestDelayMs = decoded.requestDelayMs ?? DEFAULT_ACTOR_INPUT.requestDelayMs;
		if (!Number.isInteger(requestDelayMs) || requestDelayMs < 100 || requestDelayMs > 10_000) {
			issues.push('requestDelayMs must be an integer between 100 and 10000 ms.');
		}

		const deduplicationStoreName = (
			decoded.deduplicationStoreName ?? DEFAULT_ACTOR_INPUT.deduplicationStoreName
		).trim();
		if (!/^[a-zA-Z0-9-]{3,63}$/.test(deduplicationStoreName)) {
			issues.push('deduplicationStoreName must be 3-63 alphanumeric characters or hyphens.');
		}

		if (
			startUrls.length === 0 &&
			searchQueries.length === 0 &&
			locations.length === 0 &&
			categories.length === 0 &&
			employer.length === 0
		) {
			issues.push(
				'Provide at least one startUrl, searchQuery, location, category, or employer filter.',
			);
		}

		if (issues.length > 0) {
			return yield* Effect.fail(
				new InputValidationError({
					message: issues[0],
					issues,
				}),
			);
		}

		return {
			startUrls,
			searchQueries,
			locations,
			radiusKm,
			languageMutation: decoded.languageMutation ?? DEFAULT_ACTOR_INPUT.languageMutation,
			fallbackToAlternateLanguage:
				decoded.fallbackToAlternateLanguage ?? DEFAULT_ACTOR_INPUT.fallbackToAlternateLanguage,
			categories,
			employmentTypes: decoded.employmentTypes ?? [],
			workModes: decoded.workModes ?? [],
			salaryMin,
			salaryCurrency: decoded.salaryCurrency ?? DEFAULT_ACTOR_INPUT.salaryCurrency,
			educationLevel: decoded.educationLevel ?? DEFAULT_ACTOR_INPUT.educationLevel,
			requiredLanguages,
			employer,
			publishedWithinDays,
			sortBy: decoded.sortBy ?? DEFAULT_ACTOR_INPUT.sortBy,
			maxItems,
			maxPagesPerSearch,
			deduplicateAcrossRuns:
				decoded.deduplicateAcrossRuns ?? DEFAULT_ACTOR_INPUT.deduplicateAcrossRuns,
			deduplicationStoreName,
			followExternalAts: decoded.followExternalAts ?? DEFAULT_ACTOR_INPUT.followExternalAts,
			extractContacts: decoded.extractContacts ?? DEFAULT_ACTOR_INPUT.extractContacts,
			maxConcurrency,
			requestDelayMs,
			enablePayPerEvent: decoded.enablePayPerEvent ?? DEFAULT_ACTOR_INPUT.enablePayPerEvent,
			proxyConfiguration: {
				useApifyProxy: decoded.proxyConfiguration?.useApifyProxy ?? false,
				apifyProxyGroups: decoded.proxyConfiguration?.apifyProxyGroups,
				apifyProxyCountry: decoded.proxyConfiguration?.apifyProxyCountry,
				proxyUrls: decoded.proxyConfiguration?.proxyUrls,
			},
		};
	});
}

export function parseActorInput(raw: unknown): JobsCzActorInput {
	return Effect.runSync(parseActorInputEffect(raw));
}
