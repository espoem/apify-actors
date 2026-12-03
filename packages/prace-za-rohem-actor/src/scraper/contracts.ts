import { Effect, Schema } from 'effect';
import type { PpeChargeLedger } from '@espoem/scraper-core/guardrails';
import { InputValidationError } from './errors.ts';

export type { PpeChargeLedger };

export const PzrEmploymentTypeSchema = Schema.Literals(['full-time', 'part-time', 'temporary']);
export type PzrEmploymentType = typeof PzrEmploymentTypeSchema.Type;

export const PzrEducationLevelSchema = Schema.Literals([
	'any',
	'elementary',
	'apprenticeship',
	'secondary',
	'university',
]);
export type PzrEducationLevel = typeof PzrEducationLevelSchema.Type;

export const PzrSalaryCurrencySchema = Schema.Literals(['CZK', 'EUR', 'USD']);
export type PzrSalaryCurrency = typeof PzrSalaryCurrencySchema.Type;

export const PzrSalaryPeriodSchema = Schema.Literals(['month', 'hour']);
export type PzrSalaryPeriod = typeof PzrSalaryPeriodSchema.Type;

export const PzrSortOrderSchema = Schema.Literals(['time', 'distance']);
export type PzrSortOrder = typeof PzrSortOrderSchema.Type;

export const PzrStartUrlInputSchema = Schema.Union([
	Schema.String,
	Schema.Struct({
		url: Schema.String,
	}),
]);

export const PzrProxyConfigurationInputSchema = Schema.Struct({
	useApifyProxy: Schema.optional(Schema.Boolean),
	apifyProxyGroups: Schema.optional(Schema.Array(Schema.String)),
	apifyProxyCountry: Schema.optional(Schema.String),
	proxyUrls: Schema.optional(Schema.Array(Schema.String)),
});

export const RawPraceZaRohemInputSchema = Schema.Struct({
	startUrls: Schema.optional(Schema.Array(PzrStartUrlInputSchema)),
	searchQueries: Schema.optional(Schema.Array(Schema.String)),
	locations: Schema.optional(Schema.Array(Schema.String)),
	regions: Schema.optional(Schema.Array(Schema.String)),
	radiusKm: Schema.optional(Schema.Number),
	employmentTypes: Schema.optional(Schema.Array(PzrEmploymentTypeSchema)),
	educationLevel: Schema.optional(PzrEducationLevelSchema),
	salaryMin: Schema.optional(Schema.NullOr(Schema.Number)),
	salaryPeriod: Schema.optional(PzrSalaryPeriodSchema),
	sortBy: Schema.optional(PzrSortOrderSchema),
	publishedWithinDays: Schema.optional(Schema.Number),
	onlyDirectEmployers: Schema.optional(Schema.Boolean),
	excludeKeywords: Schema.optional(Schema.Array(Schema.String)),
	includeDetails: Schema.optional(Schema.Boolean),
	extractContacts: Schema.optional(Schema.Boolean),
	includeCompanyInfo: Schema.optional(Schema.Boolean),
	includeEmployerRating: Schema.optional(Schema.Boolean),
	partitionByRegion: Schema.optional(Schema.Boolean),
	maxItems: Schema.optional(Schema.Number),
	pageLimit: Schema.optional(Schema.Number),
	deduplicateAcrossRuns: Schema.optional(Schema.Boolean),
	deduplicationStoreName: Schema.optional(Schema.String),
	maxConcurrency: Schema.optional(Schema.Number),
	requestDelayMs: Schema.optional(Schema.Number),
	enablePayPerEvent: Schema.optional(Schema.Boolean),
	proxyConfiguration: Schema.optional(PzrProxyConfigurationInputSchema),
});

export type RawPraceZaRohemInput = typeof RawPraceZaRohemInputSchema.Type;

export interface PraceZaRohemActorInput {
	readonly startUrls: readonly string[];
	readonly searchQueries: readonly string[];
	readonly locations: readonly string[];
	readonly regions: readonly string[];
	readonly radiusKm: number;
	readonly employmentTypes: readonly PzrEmploymentType[];
	readonly educationLevel: PzrEducationLevel;
	readonly salaryMin: number | null;
	readonly salaryPeriod: PzrSalaryPeriod;
	readonly sortBy: PzrSortOrder;
	readonly publishedWithinDays: number;
	readonly onlyDirectEmployers: boolean;
	readonly excludeKeywords: readonly string[];
	readonly includeDetails: boolean;
	readonly extractContacts: boolean;
	readonly includeCompanyInfo: boolean;
	readonly includeEmployerRating: boolean;
	readonly partitionByRegion: boolean;
	readonly maxItems: number;
	readonly pageLimit: number;
	readonly deduplicateAcrossRuns: boolean;
	readonly deduplicationStoreName: string;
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

export const PZR_PPE_EVENTS = {
	ACTOR_START: 'actor-start',
	JOB_LISTING: 'job-listing',
	COMPANY_INFO: 'company-info',
	EMPLOYER_RATING: 'employer-rating',
} as const;

export type PzrPpeEventName = (typeof PZR_PPE_EVENTS)[keyof typeof PZR_PPE_EVENTS];

export const PraceZaRohemAtmoskopSummarySchema = Schema.Struct({
	employerSatisfaction: Schema.NullOr(Schema.Number),
	numberOfReviews: Schema.NullOr(Schema.Number),
	stars: Schema.NullOr(Schema.Number),
	url: Schema.NullOr(Schema.String),
});

export type PraceZaRohemAtmoskopSummary = typeof PraceZaRohemAtmoskopSummarySchema.Type;

export const PraceZaRohemEmployerRatingSchema = Schema.Struct({
	url: Schema.String,
	overallScore: Schema.NullOr(Schema.Number),
	reviewCount: Schema.NullOr(Schema.Number),
	subScores: Schema.Record(Schema.String, Schema.Number),
});

export type PraceZaRohemEmployerRating = typeof PraceZaRohemEmployerRatingSchema.Type;

export const PraceZaRohemJobRecordSchema = Schema.Struct({
	jobId: Schema.String,
	url: Schema.String,
	canonicalUrl: Schema.String,
	title: Schema.String,
	company: Schema.String,
	companyUrl: Schema.NullOr(Schema.String),
	isAgency: Schema.Boolean,
	logoUrl: Schema.NullOr(Schema.String),
	location: Schema.String,
	locationDetail: Schema.NullOr(Schema.String),
	latitude: Schema.NullOr(Schema.Number),
	longitude: Schema.NullOr(Schema.Number),
	distanceKm: Schema.NullOr(Schema.Number),
	distanceLabel: Schema.NullOr(Schema.String),
	salaryRaw: Schema.NullOr(Schema.String),
	salaryMin: Schema.NullOr(Schema.Number),
	salaryMax: Schema.NullOr(Schema.Number),
	salaryCurrency: Schema.NullOr(PzrSalaryCurrencySchema),
	salaryPeriod: Schema.NullOr(PzrSalaryPeriodSchema),
	employmentTypes: Schema.Array(PzrEmploymentTypeSchema),
	requiredEducation: Schema.NullOr(PzrEducationLevelSchema),
	descriptionText: Schema.String,
	descriptionShort: Schema.NullOr(Schema.String),
	jobProperties: Schema.Record(Schema.String, Schema.String),
	atmoskop: Schema.NullOr(PraceZaRohemAtmoskopSummarySchema),
	contactName: Schema.NullOr(Schema.String),
	contactEmails: Schema.Array(Schema.String),
	contactPhones: Schema.Array(Schema.String),
	cvRequired: Schema.NullOr(Schema.Boolean),
	replyMethod: Schema.NullOr(Schema.String),
	topped: Schema.Boolean,
	valid: Schema.Boolean,
	publishedAt: Schema.NullOr(Schema.String),
	validThrough: Schema.NullOr(Schema.String),
	ageGroupLabel: Schema.NullOr(Schema.String),
	expirationLabel: Schema.NullOr(Schema.String),
	scrapedAt: Schema.String,
	sourceQuery: Schema.NullOr(Schema.String),
	sourceRegion: Schema.NullOr(Schema.String),
	companyIco: Schema.optional(Schema.NullOr(Schema.String)),
	companyLegalForm: Schema.optional(Schema.NullOr(Schema.String)),
	companyAddress: Schema.optional(Schema.NullOr(Schema.String)),
	companyNace: Schema.optional(Schema.NullOr(Schema.String)),
	employerRating: Schema.optional(Schema.NullOr(PraceZaRohemEmployerRatingSchema)),
});

export type PraceZaRohemJobRecord = typeof PraceZaRohemJobRecordSchema.Type;

export interface PraceZaRohemRunTelemetrySummary {
	readonly runId: string;
	readonly mode: 'live' | 'fixture';
	readonly startedAt: string;
	readonly finishedAt: string;
	readonly durationMs: number;
	readonly queriesExecuted: number;
	readonly pagesFetched: number;
	readonly detailsFetched: number;
	readonly jobsExtracted: number;
	readonly duplicatesSkipped: number;
	readonly filteredOutCount: number;
	readonly paginationCeilingHits: number;
	readonly regionPartitionsUsed: number;
	readonly rateLimitEvents: number;
	readonly totalBackoffDelayMs: number;
	readonly warnings: readonly string[];
	readonly ppe: PpeChargeLedger;
}

export interface PraceZaRohemScrapeResult {
	readonly input: PraceZaRohemActorInput;
	readonly compiledUrls: readonly string[];
	readonly records: readonly PraceZaRohemJobRecord[];
	readonly telemetry: PraceZaRohemRunTelemetrySummary;
}

export const DEFAULT_PZR_ACTOR_INPUT: PraceZaRohemActorInput = {
	startUrls: [],
	searchQueries: [],
	locations: [],
	regions: [],
	radiusKm: 20,
	employmentTypes: [],
	educationLevel: 'any',
	salaryMin: null,
	salaryPeriod: 'month',
	sortBy: 'time',
	publishedWithinDays: 0,
	onlyDirectEmployers: false,
	excludeKeywords: [],
	includeDetails: true,
	extractContacts: false,
	includeCompanyInfo: false,
	includeEmployerRating: false,
	partitionByRegion: false,
	maxItems: 100,
	pageLimit: 50,
	deduplicateAcrossRuns: false,
	deduplicationStoreName: 'prace-za-rohem-seen-jobs',
	maxConcurrency: 4,
	requestDelayMs: 500,
	enablePayPerEvent: false,
	proxyConfiguration: {
		useApifyProxy: false,
	},
};

function sanitizeStringList(items: readonly string[] | undefined): readonly string[] {
	if (!items) return [];
	return Array.from(new Set(items.map((item) => item.trim()).filter((item) => item.length > 0)));
}

function sanitizeStartUrls(
	items: readonly (string | { readonly url: string })[] | undefined,
): readonly string[] {
	if (!items) return [];
	return Array.from(
		new Set(
			items
				.map((item) => (typeof item === 'string' ? item : item.url).trim())
				.filter((url) => url.length > 0),
		),
	);
}

function validateNumberRange(
	name: string,
	value: number,
	min: number,
	max: number,
	issues: string[],
): number {
	if (!Number.isFinite(value) || value < min || value > max) {
		issues.push(`${name} must be between ${min} and ${max} (received ${value}).`);
		return Math.min(Math.max(min, Number.isFinite(value) ? value : min), max);
	}
	return Math.floor(value);
}

export function parsePraceZaRohemInputEffect(
	rawInput: unknown,
): Effect.Effect<PraceZaRohemActorInput, InputValidationError> {
	return Effect.gen(function* () {
		const candidate = rawInput === null || rawInput === undefined ? {} : rawInput;
		const decoded = yield* Schema.decodeUnknownEffect(RawPraceZaRohemInputSchema)(candidate).pipe(
			Effect.mapError(
				(error) =>
					new InputValidationError({
						message: 'Invalid Práce za Rohem actor input payload.',
						issues: [String(error)],
					}),
			),
		);

		const issues: string[] = [];

		const radiusKm = validateNumberRange(
			'radiusKm',
			decoded.radiusKm ?? DEFAULT_PZR_ACTOR_INPUT.radiusKm,
			1,
			100,
			issues,
		);
		const publishedWithinDays = validateNumberRange(
			'publishedWithinDays',
			decoded.publishedWithinDays ?? DEFAULT_PZR_ACTOR_INPUT.publishedWithinDays,
			0,
			365,
			issues,
		);
		const maxItems = validateNumberRange(
			'maxItems',
			decoded.maxItems ?? DEFAULT_PZR_ACTOR_INPUT.maxItems,
			1,
			50_000,
			issues,
		);
		const pageLimit = validateNumberRange(
			'pageLimit',
			decoded.pageLimit ?? DEFAULT_PZR_ACTOR_INPUT.pageLimit,
			1,
			50,
			issues,
		);
		const maxConcurrency = validateNumberRange(
			'maxConcurrency',
			decoded.maxConcurrency ?? DEFAULT_PZR_ACTOR_INPUT.maxConcurrency,
			1,
			16,
			issues,
		);
		const requestDelayMs = validateNumberRange(
			'requestDelayMs',
			decoded.requestDelayMs ?? DEFAULT_PZR_ACTOR_INPUT.requestDelayMs,
			100,
			10_000,
			issues,
		);

		let salaryMin: number | null = decoded.salaryMin ?? null;
		if (salaryMin !== null) {
			if (!Number.isFinite(salaryMin) || salaryMin < 0 || salaryMin > 10_000_000) {
				issues.push(`salaryMin must be between 0 and 10000000 (received ${salaryMin}).`);
			} else {
				salaryMin = Math.floor(salaryMin);
			}
		}

		const deduplicationStoreName = (
			decoded.deduplicationStoreName ?? DEFAULT_PZR_ACTOR_INPUT.deduplicationStoreName
		).trim();
		if (!/^[a-zA-Z0-9-]+$/.test(deduplicationStoreName)) {
			issues.push('deduplicationStoreName may only contain ASCII letters, digits, and hyphens.');
		}

		if (issues.length > 0) {
			return yield* Effect.fail(
				new InputValidationError({
					message: 'Práce za Rohem actor input failed validation.',
					issues,
				}),
			);
		}

		const extractContacts = decoded.extractContacts ?? DEFAULT_PZR_ACTOR_INPUT.extractContacts;
		// Contact Extraction Opt-In requires advert detail payloads (search responses contain no recruiter fields).
		const includeDetails = extractContacts
			? true
			: (decoded.includeDetails ?? DEFAULT_PZR_ACTOR_INPUT.includeDetails);

		return {
			startUrls: sanitizeStartUrls(decoded.startUrls),
			searchQueries: sanitizeStringList(decoded.searchQueries),
			locations: sanitizeStringList(decoded.locations),
			regions: sanitizeStringList(decoded.regions),
			radiusKm,
			employmentTypes: decoded.employmentTypes
				? Array.from(new Set(decoded.employmentTypes))
				: DEFAULT_PZR_ACTOR_INPUT.employmentTypes,
			educationLevel: decoded.educationLevel ?? DEFAULT_PZR_ACTOR_INPUT.educationLevel,
			salaryMin,
			salaryPeriod: decoded.salaryPeriod ?? DEFAULT_PZR_ACTOR_INPUT.salaryPeriod,
			sortBy: decoded.sortBy ?? DEFAULT_PZR_ACTOR_INPUT.sortBy,
			publishedWithinDays,
			onlyDirectEmployers:
				decoded.onlyDirectEmployers ?? DEFAULT_PZR_ACTOR_INPUT.onlyDirectEmployers,
			excludeKeywords: sanitizeStringList(decoded.excludeKeywords),
			includeDetails,
			extractContacts,
			includeCompanyInfo: decoded.includeCompanyInfo ?? DEFAULT_PZR_ACTOR_INPUT.includeCompanyInfo,
			includeEmployerRating:
				decoded.includeEmployerRating ?? DEFAULT_PZR_ACTOR_INPUT.includeEmployerRating,
			partitionByRegion: decoded.partitionByRegion ?? DEFAULT_PZR_ACTOR_INPUT.partitionByRegion,
			maxItems,
			pageLimit,
			deduplicateAcrossRuns:
				decoded.deduplicateAcrossRuns ?? DEFAULT_PZR_ACTOR_INPUT.deduplicateAcrossRuns,
			deduplicationStoreName,
			maxConcurrency,
			requestDelayMs,
			enablePayPerEvent: decoded.enablePayPerEvent ?? DEFAULT_PZR_ACTOR_INPUT.enablePayPerEvent,
			proxyConfiguration: {
				useApifyProxy: decoded.proxyConfiguration?.useApifyProxy ?? false,
				apifyProxyGroups: decoded.proxyConfiguration?.apifyProxyGroups,
				apifyProxyCountry: decoded.proxyConfiguration?.apifyProxyCountry,
				proxyUrls: decoded.proxyConfiguration?.proxyUrls,
			},
		};
	});
}

export function parsePraceZaRohemInput(rawInput: unknown): PraceZaRohemActorInput {
	return Effect.runSync(parsePraceZaRohemInputEffect(rawInput));
}
