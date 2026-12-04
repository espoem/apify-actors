import { randomUUID } from 'node:crypto';
import { Effect, Layer } from 'effect';
import {
	ChargeMeter,
	DeduplicationStore,
	isWithinIncrementalWindow,
	makeChargeMeterLayer,
	makeInMemoryDeduplicationLayer,
	type ExternalChargeCallback,
} from '@espoem/scraper-core/guardrails';
import {
	FriendlyRateLimiter,
	makeFriendlyRateLimiterLayer,
} from '@espoem/scraper-core/rateLimiter';
import {
	PZR_CZECH_REGIONS,
	classifyPzrStartUrlEffect,
	compilePzrTargetUrls,
	extractAutocompleteCoords,
	fetchPzrAdvertDetailEffect,
	fetchPzrAutocompleteEffect,
	fetchPzrSearchPageByUrlEffect,
	fetchPzrSearchPageEffect,
	parseCoordinateLocation,
	resolveCzechRegion,
	type PzrAdvertDetail,
	type PzrHttpTransport,
	type PzrSearchAdvert,
	type PzrSearchQueryParams,
} from './apiClient.ts';
import {
	PZR_PPE_EVENTS,
	type PraceZaRohemActorInput,
	type PraceZaRohemJobRecord,
	type PraceZaRohemScrapeResult,
	type PzrSalaryPeriod,
} from './contracts.ts';
import type { ScraperDomainError } from './errors.ts';
import {
	PZR_ENRICHMENT_MIN_DELAY_MS,
	makeAresEnricher,
	makeAtmoskopEnricher,
} from './enrichers.ts';
import { makeFixturePzrHttpTransport } from './fixtures.ts';
import {
	PZR_MAX_OFFSET_CEILING,
	PZR_MAX_UNPARTITIONED_RESULTS,
	canAcceptRecord,
	canAdvanceOffset,
	canAdvanceRegion,
	canCommitChargedRecord,
} from './invariants.ts';
import { normalizePzrJobRecord } from './normalizer.ts';

export const PZR_FRIENDLY_USER_AGENT =
	'ApifyPraceZaRohemBot/1.0 (+https://apify.com; polite-rate-limited)';

export interface PraceZaRohemProgressSnapshot {
	readonly pagesFetched: number;
	readonly detailsFetched: number;
	readonly jobsExtracted: number;
	readonly duplicatesSkipped: number;
	readonly filteredOutCount: number;
	readonly warnings: readonly string[];
}

export interface PraceZaRohemScrapeOptions {
	readonly mode?: 'live' | 'fixture';
	readonly transport?: PzrHttpTransport;
	readonly initialSeenJobIds?: readonly string[];
	readonly maxChargeEventsCap?: number;
	readonly externalCharge?: ExternalChargeCallback;
	readonly onRecord?: (record: PraceZaRohemJobRecord) => Promise<void> | void;
	readonly onProgress?: (snapshot: PraceZaRohemProgressSnapshot) => void;
	readonly nowMs?: number;
	readonly sleepImpl?: (ms: number) => Promise<void>;
}

const PZR_MONTHLY_HOURS = 160;

function normalizeSalaryAmountToPeriod(
	amount: number,
	fromPeriod: PzrSalaryPeriod,
	toPeriod: PzrSalaryPeriod,
): number {
	if (fromPeriod === toPeriod) {
		return amount;
	}
	if (fromPeriod === 'hour' && toPeriod === 'month') {
		return amount * PZR_MONTHLY_HOURS;
	}
	return amount / PZR_MONTHLY_HOURS;
}

function matchesClientFilters(
	record: PraceZaRohemJobRecord,
	input: PraceZaRohemActorInput,
	nowMs: number,
): boolean {
	if (input.onlyDirectEmployers && record.isAgency) {
		return false;
	}
	if (
		input.publishedWithinDays > 0 &&
		!isWithinIncrementalWindow(record.publishedAt, input.publishedWithinDays, nowMs)
	) {
		return false;
	}
	if (input.salaryMin !== null && input.salaryMin > 0) {
		const effectiveSalary = record.salaryMax ?? record.salaryMin;
		if (effectiveSalary === null) {
			return false;
		}
		const recordPeriod = record.salaryPeriod ?? input.salaryPeriod;
		const normalizedSalary = normalizeSalaryAmountToPeriod(
			effectiveSalary,
			recordPeriod,
			input.salaryPeriod,
		);
		if (normalizedSalary < input.salaryMin) {
			return false;
		}
	}
	if (input.excludeKeywords.length > 0) {
		const haystack =
			`${record.title} ${record.company} ${record.location} ${record.descriptionText}`.toLowerCase();
		for (const keyword of input.excludeKeywords) {
			if (haystack.includes(keyword.toLowerCase())) {
				return false;
			}
		}
	}
	return true;
}

function setUrlStartOffset(rawUrl: string, start: number, limit: number): string {
	const parsed = new URL(rawUrl);
	parsed.searchParams.set('start', String(start));
	parsed.searchParams.set('limit', String(limit));
	return parsed.toString();
}

export function runPraceZaRohemScrapeEffect(
	input: PraceZaRohemActorInput,
	options: PraceZaRohemScrapeOptions = {},
): Effect.Effect<PraceZaRohemScrapeResult, ScraperDomainError> {
	const mode = options.mode ?? 'live';
	const transport: PzrHttpTransport =
		options.transport ?? (mode === 'fixture' ? makeFixturePzrHttpTransport() : {});

	const effectiveDelayMs =
		input.includeCompanyInfo || input.includeEmployerRating
			? Math.max(PZR_ENRICHMENT_MIN_DELAY_MS, input.requestDelayMs)
			: input.requestDelayMs;

	const infraLayer = Layer.mergeAll(
		makeFriendlyRateLimiterLayer({
			minDelayMs: effectiveDelayMs,
			jitterRatio: 0.25,
			maxBackoffMs: 120_000,
			userAgent: PZR_FRIENDLY_USER_AGENT,
			sleepImpl: options.sleepImpl,
		}),
		makeInMemoryDeduplicationLayer(
			input.deduplicateAcrossRuns ? (options.initialSeenJobIds ?? []) : [],
		),
		makeChargeMeterLayer({
			enabled: input.enablePayPerEvent,
			maxEventsCap: options.maxChargeEventsCap,
			externalCharge: options.externalCharge,
		}),
	);

	return Effect.gen(function* () {
		const rateLimiter = yield* FriendlyRateLimiter;
		const dedupStore = yield* DeduplicationStore;
		const chargeMeter = yield* ChargeMeter;

		const aresEnricher = makeAresEnricher({
			enabled: input.includeCompanyInfo,
			enablePayPerEvent: input.enablePayPerEvent,
			transport,
		});
		const atmoskopEnricher = makeAtmoskopEnricher({
			enabled: input.includeEmployerRating,
			enablePayPerEvent: input.enablePayPerEvent,
			transport,
		});

		const runId = randomUUID();
		const startedAtMs = options.nowMs ?? Date.now();
		const startedAt = new Date(startedAtMs).toISOString();
		const compiledUrls = compilePzrTargetUrls(input);

		const records: PraceZaRohemJobRecord[] = [];
		const warnings: string[] = [];
		let queriesExecuted = 0;
		let pagesFetched = 0;
		let detailsFetched = 0;
		let duplicatesSkipped = 0;
		let filteredOutCount = 0;
		let paginationCeilingHits = 0;
		let regionPartitionsUsed = 0;
		let limitReached = false;

		const emitProgress = (): void => {
			options.onProgress?.({
				pagesFetched,
				detailsFetched,
				jobsExtracted: records.length,
				duplicatesSkipped,
				filteredOutCount,
				warnings: [...warnings],
			});
		};

		const addWarningOnce = (warning: string): void => {
			if (!warnings.includes(warning)) {
				warnings.push(warning);
			}
		};

		if (
			input.sortBy === 'distance' &&
			input.locations.length === 0 &&
			input.regions.length === 0 &&
			input.startUrls.length === 0 &&
			!input.partitionByRegion
		) {
			addWarningOnce(
				'sortBy="distance" was requested without locations, regions, or startUrls origin; Práce za Rohem requires a geographic origin to compute distances, so distanceKm will remain null.',
			);
		}

		if (input.enablePayPerEvent) {
			const startCharge = yield* chargeMeter.charge(PZR_PPE_EVENTS.ACTOR_START, 1);
			if (startCharge.eventChargeLimitReached) {
				limitReached = true;
			}
		}

		const processCandidate = (
			search: PzrSearchAdvert | null,
			preloadedDetail: PzrAdvertDetail | null,
			sourceQuery: string | null,
			sourceRegion: string | null,
		): Effect.Effect<void, ScraperDomainError, FriendlyRateLimiter | ChargeMeter> =>
			Effect.gen(function* () {
				if (!canAcceptRecord(records.length, input.maxItems, limitReached)) {
					return;
				}
				const jobId = (preloadedDetail?.id ?? search?.id ?? '').trim();
				if (!jobId) return;

				const alreadySeen = yield* dedupStore.hasSeen(jobId);
				if (alreadySeen) {
					duplicatesSkipped += 1;
					return;
				}

				if (input.onlyDirectEmployers && search?.['personal-agency']) {
					filteredOutCount += 1;
					return;
				}

				let detail = preloadedDetail;
				if (!detail && input.includeDetails) {
					const fetched = yield* fetchPzrAdvertDetailEffect(jobId, transport).pipe(
						Effect.catchTag('ExtractionError', (err) => {
							addWarningOnce(`Skipped detail fetch for ${jobId}: ${err.reason}`);
							return Effect.succeed<PzrAdvertDetail | null>(null);
						}),
					);
					if (fetched) {
						detail = fetched;
						detailsFetched += 1;
					}
				}

				const record = normalizePzrJobRecord({
					search,
					detail,
					extractContacts: input.extractContacts,
					scrapedAt: new Date(options.nowMs ?? Date.now()).toISOString(),
					sourceQuery,
					sourceRegion,
				});

				if (!matchesClientFilters(record, input, startedAtMs)) {
					filteredOutCount += 1;
					return;
				}

				if (input.enablePayPerEvent) {
					const chargeResult = yield* chargeMeter.charge(PZR_PPE_EVENTS.JOB_LISTING, 1);
					if (chargeResult.eventChargeLimitReached) {
						limitReached = true;
					}
					if (
						!canCommitChargedRecord(chargeResult.chargedCount, chargeResult.eventChargeLimitReached)
					) {
						return;
					}
				}

				yield* dedupStore.markSeen(jobId);

				let finalRecord: PraceZaRohemJobRecord = record;

				if (input.includeCompanyInfo && record.company) {
					const aresOutcome = yield* aresEnricher.enrich(record.company).pipe(
						Effect.catch((err) => {
							addWarningOnce(`Skipped ARES enrichment for "${record.company}": ${err.message}`);
							return Effect.succeed({
								data: null,
								cached: false,
								charged: false,
								limitReached: false,
							});
						}),
					);
					if (aresOutcome.limitReached) {
						limitReached = true;
					}
					if (aresOutcome.data) {
						finalRecord = {
							...finalRecord,
							companyIco: aresOutcome.data.companyIco,
							companyLegalForm: aresOutcome.data.companyLegalForm,
							companyAddress: aresOutcome.data.companyAddress,
							companyNace: aresOutcome.data.companyNace,
						};
					}
				}

				if (input.includeEmployerRating && record.atmoskop?.url) {
					const atmoskopOutcome = yield* atmoskopEnricher
						.enrich({
							company: record.company,
							atmoskopUrl: record.atmoskop.url,
						})
						.pipe(
							Effect.catch((err) => {
								addWarningOnce(
									`Skipped Atmoskop enrichment for "${record.company}": ${err.message}`,
								);
								return Effect.succeed({
									data: null,
									cached: false,
									charged: false,
									limitReached: false,
								});
							}),
						);
					if (atmoskopOutcome.limitReached) {
						limitReached = true;
					}
					if (atmoskopOutcome.data) {
						finalRecord = {
							...finalRecord,
							employerRating: atmoskopOutcome.data,
						};
					}
				}

				records.push(finalRecord);
				if (options.onRecord) {
					yield* Effect.promise(() => Promise.resolve(options.onRecord?.(finalRecord)));
				}
				emitProgress();
			});

		const runPaginatedSearch = (
			baseParams: Omit<PzrSearchQueryParams, 'start' | 'limit'>,
			explicitApiUrl: string | null,
			sourceQuery: string | null,
			sourceRegion: string | null,
		): Effect.Effect<void, ScraperDomainError, FriendlyRateLimiter | ChargeMeter> =>
			Effect.gen(function* () {
				let start = 0;
				queriesExecuted += 1;

				while (canAcceptRecord(records.length, input.maxItems, limitReached)) {
					const pageResponse = explicitApiUrl
						? yield* fetchPzrSearchPageByUrlEffect(
								setUrlStartOffset(explicitApiUrl, start, input.pageLimit),
								transport,
							)
						: yield* fetchPzrSearchPageEffect(
								{
									...baseParams,
									start,
									limit: input.pageLimit,
								},
								transport,
							);
					pagesFetched += 1;

					if (pageResponse.numFound > PZR_MAX_UNPARTITIONED_RESULTS && !input.partitionByRegion) {
						addWarningOnce(
							`Query returned numFound=${pageResponse.numFound}, exceeding Práce za Rohem's ${PZR_MAX_UNPARTITIONED_RESULTS}-item unpartitioned ceiling (start <= ${PZR_MAX_OFFSET_CEILING}). Enable partitionByRegion: true or narrow filters to avoid truncation.`,
						);
					}

					const batch = pageResponse.adverts ?? [];
					for (const advert of batch) {
						if (!canAcceptRecord(records.length, input.maxItems, limitReached)) {
							break;
						}
						yield* processCandidate(advert, null, sourceQuery, sourceRegion);
					}

					const exhaustedResults =
						batch.length === 0 ||
						batch.length < input.pageLimit ||
						start + batch.length >= pageResponse.numFound;
					if (exhaustedResults) {
						break;
					}

					if (
						!canAdvanceOffset(
							start,
							input.pageLimit,
							PZR_MAX_OFFSET_CEILING,
							records.length,
							input.maxItems,
							limitReached,
						)
					) {
						if (start + input.pageLimit > PZR_MAX_OFFSET_CEILING) {
							paginationCeilingHits += 1;
						}
						break;
					}

					start += input.pageLimit;
				}
			});

		// 1. Direct startUrls
		for (const rawStartUrl of input.startUrls) {
			if (!canAcceptRecord(records.length, input.maxItems, limitReached)) break;
			const classified = yield* classifyPzrStartUrlEffect(rawStartUrl);
			if (classified.kind === 'detail') {
				const detail = yield* fetchPzrAdvertDetailEffect(classified.jobId, transport);
				detailsFetched += 1;
				yield* processCandidate(null, detail, null, null);
			} else if (classified.kind === 'search-api') {
				yield* runPaginatedSearch({}, classified.url, null, null);
			} else {
				const region = classified.regionSlug ? resolveCzechRegion(classified.regionSlug) : null;
				const lat = classified.lat ?? region?.lat;
				const lon = classified.lon ?? region?.lon;
				const hasOrigin = (lat !== undefined && lon !== undefined) || region !== null;
				yield* runPaginatedSearch(
					{
						query: classified.query ?? undefined,
						region: region?.slug,
						lat,
						lon,
						radiusKm: hasOrigin ? (classified.radiusKm ?? input.radiusKm) : undefined,
						employmentTypes: input.employmentTypes,
						educationLevel: input.educationLevel,
						salaryMin: input.salaryMin,
						salaryPeriod: input.salaryPeriod,
						sortBy: input.sortBy,
					},
					null,
					classified.query,
					region?.slug ?? null,
				);
			}
		}

		// 2. Structured queries (with optional 14-kraje Region Partitioning)
		const queries = input.searchQueries.length > 0 ? input.searchQueries : [''];
		const hasStructuredRun =
			input.startUrls.length === 0 ||
			input.searchQueries.length > 0 ||
			input.locations.length > 0 ||
			input.regions.length > 0 ||
			input.partitionByRegion;

		if (hasStructuredRun && canAcceptRecord(records.length, input.maxItems, limitReached)) {
			if (input.partitionByRegion) {
				let regionIndex = 0;
				while (regionIndex < PZR_CZECH_REGIONS.length) {
					const region = PZR_CZECH_REGIONS[regionIndex];
					regionPartitionsUsed += 1;
					for (const query of queries) {
						if (!canAcceptRecord(records.length, input.maxItems, limitReached)) break;
						yield* runPaginatedSearch(
							{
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
							},
							null,
							query || null,
							region.slug,
						);
					}
					if (
						!canAdvanceRegion(
							input.partitionByRegion,
							regionIndex,
							PZR_CZECH_REGIONS.length,
							records.length,
							input.maxItems,
							limitReached,
						)
					) {
						break;
					}
					regionIndex += 1;
				}
			} else if (input.regions.length > 0) {
				for (const regionRaw of input.regions) {
					if (!canAcceptRecord(records.length, input.maxItems, limitReached)) break;
					const resolved = resolveCzechRegion(regionRaw);
					for (const query of queries) {
						if (!canAcceptRecord(records.length, input.maxItems, limitReached)) break;
						yield* runPaginatedSearch(
							{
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
							},
							null,
							query || null,
							resolved?.slug ?? regionRaw,
						);
					}
				}
			} else {
				const locations = input.locations.length > 0 ? input.locations : [''];
				const resolvedCoordsCache = new Map<
					string,
					{ readonly lat: number; readonly lon: number } | null
				>();

				const resolveLocationCoords = (
					rawLocation: string,
				): Effect.Effect<
					{ readonly lat: number; readonly lon: number } | null,
					ScraperDomainError,
					FriendlyRateLimiter
				> =>
					Effect.gen(function* () {
						const trimmed = rawLocation.trim();
						if (!trimmed) return null;
						const cacheKey = trimmed.toLowerCase();
						if (resolvedCoordsCache.has(cacheKey)) {
							return resolvedCoordsCache.get(cacheKey) ?? null;
						}

						const directCoords = parseCoordinateLocation(trimmed);
						if (directCoords) {
							resolvedCoordsCache.set(cacheKey, directCoords);
							return directCoords;
						}

						const suggestions = yield* fetchPzrAutocompleteEffect(trimmed, transport).pipe(
							Effect.catch((err) => {
								addWarningOnce(
									`Failed to geocode location "${trimmed}" via autocomplete: ${err.message}`,
								);
								return Effect.succeed([]);
							}),
						);
						const coords = extractAutocompleteCoords(suggestions[0]);
						if (coords) {
							resolvedCoordsCache.set(cacheKey, coords);
							return coords;
						}

						const matchedRegion = resolveCzechRegion(trimmed);
						if (matchedRegion) {
							const fallback = { lat: matchedRegion.lat, lon: matchedRegion.lon };
							resolvedCoordsCache.set(cacheKey, fallback);
							return fallback;
						}

						addWarningOnce(
							`Could not resolve coordinates for location "${trimmed}"; falling back to raw prettyUrl.`,
						);
						resolvedCoordsCache.set(cacheKey, null);
						return null;
					});

				for (const query of queries) {
					for (const location of locations) {
						if (!canAcceptRecord(records.length, input.maxItems, limitReached)) break;
						const coords = location ? yield* resolveLocationCoords(location) : null;
						yield* runPaginatedSearch(
							{
								query: query || undefined,
								location: coords ? undefined : location || undefined,
								lat: coords?.lat,
								lon: coords?.lon,
								radiusKm: location ? input.radiusKm : undefined,
								employmentTypes: input.employmentTypes,
								educationLevel: input.educationLevel,
								salaryMin: input.salaryMin,
								salaryPeriod: input.salaryPeriod,
								sortBy: input.sortBy,
							},
							null,
							query || null,
							null,
						);
					}
				}
			}
		}

		if (input.sortBy === 'time') {
			records.sort((a, b) => {
				const timeA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
				const timeB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
				return timeB - timeA;
			});
		} else if (input.sortBy === 'distance') {
			records.sort((a, b) => {
				const distA = a.distanceKm ?? Number.POSITIVE_INFINITY;
				const distB = b.distanceKm ?? Number.POSITIVE_INFINITY;
				return distA - distB;
			});
		}

		const finishedAtMs = options.nowMs ?? Date.now();
		const rateStats = yield* rateLimiter.getStats();
		const ppe = yield* chargeMeter.getLedger();

		return {
			input,
			compiledUrls,
			records,
			telemetry: {
				runId,
				mode,
				startedAt,
				finishedAt: new Date(finishedAtMs).toISOString(),
				durationMs: Math.max(0, finishedAtMs - startedAtMs),
				queriesExecuted,
				pagesFetched,
				detailsFetched,
				jobsExtracted: records.length,
				duplicatesSkipped,
				filteredOutCount,
				paginationCeilingHits,
				regionPartitionsUsed,
				rateLimitEvents: rateStats.rateLimitEvents,
				totalBackoffDelayMs: rateStats.totalDelayMs,
				warnings,
				ppe,
			},
		};
	}).pipe(Effect.provide(infraLayer));
}

export function runPraceZaRohemScrape(
	input: PraceZaRohemActorInput,
	options: PraceZaRohemScrapeOptions = {},
): Promise<PraceZaRohemScrapeResult> {
	return Effect.runPromise(runPraceZaRohemScrapeEffect(input, options));
}
