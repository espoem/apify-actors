import { randomUUID } from 'node:crypto';
import { CheerioCrawler, RequestQueue, type ProxyConfiguration } from 'crawlee';
import { Effect, Layer } from 'effect';
import {
	type CapybaraWidgetConfig,
	detectCapybaraMicrosite,
	fetchCapybaraJobAd,
} from './capybara.ts';
import {
	type JobsCzActorInput,
	type NormalizedJobRecord,
	type ResolvedLanguage,
	type RunTelemetrySummary,
	type ScrapeResult,
	type SourceTemplate,
	parseActorInputEffect,
} from './contracts.ts';
import { CrawlExecutionError, type ScraperDomainError } from './errors.ts';
import {
	type SearchCardSummary,
	composeNormalizedJobRecord,
	extractCapybaraJobDetail,
	extractJobDetail,
	extractSearchPage,
	mergeExternalAtsEnrichment,
} from './extractors.ts';
import { createDeterministicFixtures } from './fixtures.ts';
import {
	ChargeMeter,
	DeduplicationStore,
	type ExternalChargeCallback,
	PPE_EVENTS,
	isWithinIncrementalWindow,
	makeChargeMeterLayer,
	makeInMemoryDeduplicationLayer,
} from './guardrails.ts';
import {
	canAcceptRecord,
	canCommitChargedRecord,
	canEnqueueNextPage,
	canTriggerLanguageFallback,
} from './invariants.ts';
import {
	FRIENDLY_USER_AGENT,
	FriendlyRateLimiter,
	makeFriendlyRateLimiterLayer,
} from './rateLimiter.ts';
import { assertSafeTargetUrlEffect } from './security.ts';
import {
	buildNextPageUrl,
	buildSearchUrls,
	classifyJobsCzUrl,
	matchesFacetFilters,
	resolveLanguagePlan,
} from './urlCompiler.ts';

const CLASSIC_BETA_BUCKET_COOKIE = 'beta_bucket=5%3AB';
const CLASSIC_JOBSCZ_HOSTS = new Set(['www.jobs.cz', 'jobs.cz']);

function getHeaderCaseInsensitive(
	headers: Record<string, string | undefined> | undefined,
	name: string,
): string | undefined {
	if (!headers) return undefined;
	const target = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === target && typeof value === 'string') {
			return value;
		}
	}
	return undefined;
}

function omitHeaderCaseInsensitive(
	headers: Record<string, string | undefined> | undefined,
	namesToOmit: ReadonlySet<string>,
): Record<string, string> {
	const result: Record<string, string> = {};
	if (!headers) return result;
	for (const [key, value] of Object.entries(headers)) {
		if (typeof value === 'string' && !namesToOmit.has(key.toLowerCase())) {
			result[key] = value;
		}
	}
	return result;
}

/**
 * Builds request headers for Jobs.cz navigation.
 * Keeps `www.jobs.cz` on the classic SSR bucket (`beta_bucket=5%3AB`) so random A/B bucketing
 * does not redirect classic scrapes onto `beta.jobs.cz`, while leaving explicit `beta.jobs.cz`
 * and branded microsite hosts untouched.
 */
export function buildNavigationHeaders(
	requestUrl: string,
	existingHeaders?: Record<string, string | undefined>,
): Record<string, string> {
	const hostname = new URL(requestUrl).hostname.toLowerCase();
	const acceptLanguage =
		classifyJobsCzUrl(requestUrl).languageMutation === 'en'
			? 'en-US,en;q=0.9,cs;q=0.5'
			: 'cs-CZ,cs;q=0.9,en;q=0.6';

	const existingCookie = getHeaderCaseInsensitive(existingHeaders, 'cookie');
	const nextHeaders = omitHeaderCaseInsensitive(
		existingHeaders,
		new Set(['accept-language', 'cookie']),
	);
	nextHeaders['accept-language'] = acceptLanguage;

	if (CLASSIC_JOBSCZ_HOSTS.has(hostname)) {
		if (!existingCookie || existingCookie.trim().length === 0) {
			nextHeaders.cookie = CLASSIC_BETA_BUCKET_COOKIE;
		} else if (!/(?:^|;\s*)beta_bucket=/.test(existingCookie)) {
			nextHeaders.cookie = `${existingCookie.replace(/;\s*$/, '')}; ${CLASSIC_BETA_BUCKET_COOKIE}`;
		} else {
			nextHeaders.cookie = existingCookie;
		}
	} else if (existingCookie) {
		nextHeaders.cookie = existingCookie;
	}

	return nextHeaders;
}

/**
 * Validates any redirected effective URL against SSRF/host policy and records a warning
 * when navigation crosses subdomains (for example `www.jobs.cz` -> `beta.jobs.cz`).
 */
export async function inspectAndValidateEffectiveUrl(
	requestedUrl: string,
	effectiveUrl: string,
	counters: { securityBlockedUrls: number; warnings: string[] },
): Promise<boolean> {
	if (effectiveUrl !== requestedUrl) {
		const redirectCheck = await Effect.runPromise(
			Effect.result(assertSafeTargetUrlEffect(effectiveUrl, { allowExternalHosts: false })),
		);
		if (redirectCheck._tag === 'Failure') {
			counters.securityBlockedUrls += 1;
			counters.warnings.push(
				`Blocked redirected URL (${requestedUrl} -> ${effectiveUrl}): ${redirectCheck.failure.reason}`,
			);
			return false;
		}
	}

	try {
		const requestedHost = new URL(requestedUrl).hostname.toLowerCase();
		const effectiveHost = new URL(effectiveUrl).hostname.toLowerCase();
		if (effectiveHost !== requestedHost) {
			counters.warnings.push(
				`Cross-subdomain redirect detected (${requestedHost} -> ${effectiveHost}): ${requestedUrl} -> ${effectiveUrl}`,
			);
		}
	} catch {
		// Unparseable URL is already rejected by assertSafeTargetUrlEffect above.
	}

	return true;
}

export interface ScrapeProgressSnapshot {
	readonly phase: string;
	readonly pagesCrawled: number;
	readonly jobsDiscovered: number;
	readonly jobsExtracted: number;
}

const yieldToEventLoop = (): Promise<void> =>
	new Promise<void>((resolve) => {
		setImmediate(resolve);
	});

export interface ScrapeExecutionOptions {
	readonly mode?: 'fixture' | 'live';
	readonly initialSeenJobIds?: readonly string[];
	readonly proxyConfiguration?: ProxyConfiguration;
	readonly externalCharge?: ExternalChargeCallback;
	readonly maxPpeEventsCap?: number;
	readonly onRecord?: (record: NormalizedJobRecord) => Promise<void> | void;
	readonly onProgress?: (progress: ScrapeProgressSnapshot) => void;
	readonly nowMs?: number;
}

interface MutableTelemetryCounters {
	pagesCrawled: number;
	jobsDiscovered: number;
	jobsDeduplicated: number;
	jobsFilteredOut: number;
	filteredOutBreakdown: Record<string, number>;
	externalAtsVisited: number;
	contactsFound: number;
	securityBlockedUrls: number;
	fallbackLanguageTriggered: boolean;
	languageBreakdown: Record<ResolvedLanguage, number>;
	templateBreakdown: Record<SourceTemplate, number>;
	warnings: string[];
}

function isStartUrlsOnlyInput(input: JobsCzActorInput): boolean {
	return (
		input.startUrls.length > 0 &&
		input.searchQueries.length === 0 &&
		input.locations.length === 0 &&
		input.categories.length === 0 &&
		input.employer.length === 0
	);
}

function classifyFilterReason(reason: string | undefined): string {
	if (!reason) return 'other';
	if (reason.includes('window')) return 'outsideDateWindow';
	if (reason.includes('Salary')) return 'salaryBelowMin';
	if (reason.includes('Work mode')) return 'workModeMismatch';
	if (reason.includes('Employment')) return 'employmentTypeMismatch';
	if (reason.includes('education')) return 'educationExceedsMax';
	if (reason.includes('language')) return 'languageMismatch';
	if (reason.includes('Employer')) return 'employerMismatch';
	return 'other';
}

function createInitialCounters(): MutableTelemetryCounters {
	return {
		pagesCrawled: 0,
		jobsDiscovered: 0,
		jobsDeduplicated: 0,
		jobsFilteredOut: 0,
		filteredOutBreakdown: {},
		externalAtsVisited: 0,
		contactsFound: 0,
		securityBlockedUrls: 0,
		fallbackLanguageTriggered: false,
		languageBreakdown: { cs: 0, en: 0 },
		templateBreakdown: {
			'json-ld': 0,
			'jobs-standard': 0,
			'branded-microsite': 0,
			'external-ats': 0,
		},
		warnings: [],
	};
}

function finalizeRecordEffect(
	record: NormalizedJobRecord,
	input: JobsCzActorInput,
	records: NormalizedJobRecord[],
	counters: MutableTelemetryCounters,
	onRecord: ScrapeExecutionOptions['onRecord'],
	nowMs: number,
): Effect.Effect<boolean, never, DeduplicationStore | ChargeMeter> {
	return Effect.gen(function* () {
		const dedup = yield* DeduplicationStore;
		const meter = yield* ChargeMeter;

		if (!canAcceptRecord(records.length, input.maxItems, yield* meter.isLimitReached())) {
			return false;
		}

		if (yield* dedup.hasSeen(record.jobId)) {
			counters.jobsDeduplicated += 1;
			return false;
		}

		if (
			!isWithinIncrementalWindow(
				record.publishedAt,
				input.publishedWithinDays,
				nowMs,
				record.updatedAt,
			)
		) {
			counters.jobsFilteredOut += 1;
			counters.filteredOutBreakdown.outsideDateWindow =
				(counters.filteredOutBreakdown.outsideDateWindow ?? 0) + 1;
			return false;
		}

		const filterCheck = matchesFacetFilters(record, input, nowMs);
		if (!filterCheck.matched) {
			counters.jobsFilteredOut += 1;
			const reasonKey = classifyFilterReason(filterCheck.reason);
			counters.filteredOutBreakdown[reasonKey] =
				(counters.filteredOutBreakdown[reasonKey] ?? 0) + 1;
			return false;
		}

		// Charge BEFORE pushing so user PPE spend caps can never be exceeded (verified by crawlPipeline.tla.ts)
		const chargeRes = yield* meter.charge(PPE_EVENTS.JOB_LISTING_SCRAPED, 1);
		if (!canCommitChargedRecord(chargeRes.chargedCount, chargeRes.eventChargeLimitReached)) {
			return false;
		}

		yield* dedup.markSeen(record.jobId);
		records.push(record);
		counters.languageBreakdown[record.languageMutation] += 1;
		counters.templateBreakdown[record.sourceTemplate] += 1;
		if (record.contactEmails.length > 0 || record.contactPhones.length > 0) {
			counters.contactsFound += 1;
		}

		if (onRecord) {
			yield* Effect.promise(() => Promise.resolve(onRecord(record)));
		}

		if (record.isExternalAts && !chargeRes.eventChargeLimitReached) {
			yield* meter.charge(PPE_EVENTS.EXTERNAL_ATS_ENRICHED, 1);
		}

		return true;
	});
}

function runFixturePipelineEffect(
	input: JobsCzActorInput,
	options: ScrapeExecutionOptions,
	counters: MutableTelemetryCounters,
): Effect.Effect<
	readonly NormalizedJobRecord[],
	never,
	DeduplicationStore | ChargeMeter | FriendlyRateLimiter
> {
	return Effect.gen(function* () {
		const fixtures = createDeterministicFixtures();
		const records: NormalizedJobRecord[] = [];
		const plan = resolveLanguagePlan(input);
		const nowMs = options.nowMs ?? Date.now();
		const scrapedAt = new Date(nowMs).toISOString();
		const meter = yield* ChargeMeter;
		const limiter = yield* FriendlyRateLimiter;

		const processLanguage = (language: ResolvedLanguage) =>
			Effect.gen(function* () {
				const pages = fixtures.searchPages[language].slice(0, input.maxPagesPerSearch);
				for (let pageIdx = 0; pageIdx < pages.length; pageIdx += 1) {
					if (records.length >= input.maxItems || (yield* meter.isLimitReached())) break;

					const searchUrl =
						language === 'en'
							? `https://www.jobs.cz/en/?page=${pageIdx + 1}`
							: `https://www.jobs.cz/prace/?page=${pageIdx + 1}`;
					yield* limiter.acquireSlot('www.jobs.cz');
					counters.pagesCrawled += 1;

					const extracted = extractSearchPage(pages[pageIdx], searchUrl);
					counters.jobsDiscovered += extracted.cards.length;

					for (const card of extracted.cards) {
						if (records.length >= input.maxItems || (yield* meter.isLimitReached())) break;

						const urlCheck = yield* Effect.result(
							assertSafeTargetUrlEffect(card.detailUrl, { allowExternalHosts: false }),
						);
						if (urlCheck._tag === 'Failure') {
							counters.securityBlockedUrls += 1;
							counters.warnings.push(`Blocked unsafe URL: ${urlCheck.failure.reason}`);
							continue;
						}

						const detailHtml =
							fixtures.detailPages[card.detailUrl] ??
							fixtures.detailPages[card.detailUrl.replace('/en/rpd/', '/rpd/')];
						if (!detailHtml) continue;

						let draft = extractJobDetail(detailHtml, card.detailUrl, {
							cardFallback: card,
							extractContacts: input.extractContacts,
							nowMs,
						});

						if (input.followExternalAts && draft.externalAtsUrl) {
							const extCheck = yield* Effect.result(
								assertSafeTargetUrlEffect(draft.externalAtsUrl, { allowExternalHosts: true }),
							);
							if (extCheck._tag === 'Failure') {
								counters.securityBlockedUrls += 1;
								counters.warnings.push(
									`Blocked external ATS URL (${draft.externalAtsUrl}): ${extCheck.failure.reason}`,
								);
							} else {
								const extHtml = fixtures.externalAtsPages[draft.externalAtsUrl];
								if (extHtml) {
									counters.externalAtsVisited += 1;
									const extDraft = extractJobDetail(extHtml, draft.externalAtsUrl, {
										cardFallback: card,
										extractContacts: input.extractContacts,
										nowMs,
									});
									draft = mergeExternalAtsEnrichment(draft, extDraft);
								}
							}
						}

						const normalized = composeNormalizedJobRecord(draft, scrapedAt);
						yield* finalizeRecordEffect(
							normalized,
							input,
							records,
							counters,
							options.onRecord,
							nowMs,
						);
					}
				}
			});

		yield* processLanguage(plan.primary);

		if (
			!isStartUrlsOnlyInput(input) &&
			canTriggerLanguageFallback(
				plan.allowFallback,
				records.length,
				input.maxItems,
				yield* meter.isLimitReached(),
			)
		) {
			const alternateTargets = buildSearchUrls(input, plan.alternate);
			if (alternateTargets.length > 0) {
				counters.fallbackLanguageTriggered = true;
				yield* processLanguage(plan.alternate);
			}
		}

		return records;
	});
}

async function fetchExternalAtsSafely(
	url: string,
	limiter: { acquireSlot: (host: string) => Effect.Effect<number> },
): Promise<string | null> {
	const parsed = new URL(url);
	await Effect.runPromise(limiter.acquireSlot(parsed.hostname));

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 10_000);
	try {
		const response = await fetch(url, {
			method: 'GET',
			redirect: 'manual',
			signal: controller.signal,
			headers: {
				'User-Agent': FRIENDLY_USER_AGENT,
				Accept: 'text/html,application/xhtml+xml',
			},
		});
		if (!response.ok) return null;
		const maxBytes = 2_000_000;
		const contentLength = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
		if (contentLength > maxBytes) return null;

		if (!response.body) {
			const text = await response.text();
			return text.slice(0, maxBytes);
		}

		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let totalBytes = 0;
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			const remaining = maxBytes - totalBytes;
			if (value.byteLength >= remaining) {
				chunks.push(value.subarray(0, remaining));
				totalBytes += remaining;
				await reader.cancel().catch(() => undefined);
				break;
			}
			chunks.push(value);
			totalBytes += value.byteLength;
		}
		const merged = new Uint8Array(totalBytes);
		let offset = 0;
		for (const chunk of chunks) {
			merged.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return new TextDecoder().decode(merged);
	} catch {
		return null;
	} finally {
		clearTimeout(timeout);
	}
}

interface CrawlRequestUserData {
	readonly kind: 'search' | 'detail';
	readonly pageNumber?: number;
	readonly cardFallback?: Partial<SearchCardSummary>;
}

function runLiveCrawlerEffect(
	input: JobsCzActorInput,
	options: ScrapeExecutionOptions,
	counters: MutableTelemetryCounters,
): Effect.Effect<
	readonly NormalizedJobRecord[],
	CrawlExecutionError,
	DeduplicationStore | ChargeMeter | FriendlyRateLimiter
> {
	return Effect.gen(function* () {
		const dedup = yield* DeduplicationStore;
		const meter = yield* ChargeMeter;
		const limiter = yield* FriendlyRateLimiter;
		const records: NormalizedJobRecord[] = [];
		const enqueuedJobIds = new Set<string>();
		const widgetConfigCache = new Map<string, CapybaraWidgetConfig>();
		const nowMs = options.nowMs ?? Date.now();
		const scrapedAt = new Date(nowMs).toISOString();
		const plan = resolveLanguagePlan(input);

		const emitProgress = (phase: string) => {
			options.onProgress?.({
				phase,
				pagesCrawled: counters.pagesCrawled,
				jobsDiscovered: counters.jobsDiscovered,
				jobsExtracted: records.length,
			});
		};

		const runPhase = async (targets: readonly { url: string; kind: 'search' | 'detail' }[]) => {
			const safeSeeds: { url: string; userData: CrawlRequestUserData }[] = [];

			for (const target of targets) {
				const check = await Effect.runPromise(
					Effect.result(assertSafeTargetUrlEffect(target.url, { allowExternalHosts: false })),
				);
				if (check._tag === 'Failure') {
					counters.securityBlockedUrls += 1;
					counters.warnings.push(`Blocked startUrl (${target.url}): ${check.failure.reason}`);
					continue;
				}
				safeSeeds.push({
					url: target.url,
					userData: { kind: target.kind, pageNumber: 1 },
				});
			}

			if (safeSeeds.length === 0) return;

			emitProgress('Fetching Jobs.cz search pages');

			const requestQueue = await RequestQueue.open(`jobs-cz-${randomUUID()}`);
			const crawler = new CheerioCrawler({
				requestQueue,
				proxyConfiguration: options.proxyConfiguration,
				maxConcurrency: input.maxConcurrency,
				maxRequestRetries: 3,
				requestHandlerTimeoutSecs: 30,
				preNavigationHooks: [
					async ({ request }) => {
						const host = new URL(request.url).hostname;
						await Effect.runPromise(limiter.acquireSlot(host));
						request.headers = buildNavigationHeaders(request.url, request.headers);
					},
				],
				async requestHandler({ request, $, body, response }) {
					const limitReached = await Effect.runPromise(meter.isLimitReached());
					if (!canAcceptRecord(records.length, input.maxItems, limitReached)) {
						crawler.stop();
						return;
					}

					const statusCode = response?.status ?? 200;
					if (statusCode === 429) {
						const retryAfter = response?.headers?.get('retry-after') ?? undefined;
						await Effect.runPromise(
							limiter.recordRateLimit(
								new URL(request.url).hostname,
								request.retryCount + 1,
								retryAfter,
							),
						);
						throw new Error('HTTP 429 received; backing off politely');
					}

					await yieldToEventLoop();
					const html = Buffer.isBuffer(body)
						? body.toString('utf8')
						: typeof body === 'string'
							? body
							: String(body);
					const userData = (request.userData ?? { kind: 'search' }) as CrawlRequestUserData;
					const effectiveUrl = request.loadedUrl ?? request.url;
					const isSafeEffectiveUrl = await inspectAndValidateEffectiveUrl(
						request.url,
						effectiveUrl,
						counters,
					);
					if (!isSafeEffectiveUrl) {
						return;
					}
					counters.pagesCrawled += 1;

					if (userData.kind === 'search') {
						const searchData = extractSearchPage(html, effectiveUrl, $);
						counters.jobsDiscovered += searchData.cards.length;
						emitProgress(`Discovered ${counters.jobsDiscovered} listings, fetching details`);

						const detailRequests: {
							url: string;
							uniqueKey: string;
							userData: CrawlRequestUserData;
						}[] = [];
						for (const card of searchData.cards) {
							if (records.length + detailRequests.length >= input.maxItems * 2) break;
							if (
								enqueuedJobIds.has(card.jobId) ||
								(await Effect.runPromise(dedup.hasSeen(card.jobId)))
							) {
								counters.jobsDeduplicated += 1;
								continue;
							}
							const safeDetail = await Effect.runPromise(
								Effect.result(
									assertSafeTargetUrlEffect(card.detailUrl, { allowExternalHosts: false }),
								),
							);
							if (safeDetail._tag === 'Failure') {
								counters.securityBlockedUrls += 1;
								continue;
							}
							enqueuedJobIds.add(card.jobId);
							detailRequests.push({
								url: card.detailUrl,
								uniqueKey: `detail:${card.jobId}`,
								userData: { kind: 'detail', cardFallback: card },
							});
						}

						if (detailRequests.length > 0) {
							await crawler.addRequests(detailRequests);
						}

						const currentPage = userData.pageNumber ?? 1;
						const nextUrl =
							searchData.nextPageUrl ??
							(searchData.cards.length >= 25
								? buildNextPageUrl(effectiveUrl, currentPage + 1)
								: null);
						if (
							nextUrl &&
							canEnqueueNextPage(
								currentPage,
								input.maxPagesPerSearch,
								records.length,
								input.maxItems,
								limitReached,
							) &&
							searchData.cards.length > 0
						) {
							const safeNext = await Effect.runPromise(
								Effect.result(assertSafeTargetUrlEffect(nextUrl, { allowExternalHosts: false })),
							);
							if (safeNext._tag === 'Success') {
								await crawler.addRequests([
									{
										url: nextUrl,
										userData: { kind: 'search', pageNumber: currentPage + 1 },
									},
								]);
							}
						}
						return;
					}

					// Detail page extraction (reuse Crawlee's pre-parsed $ to avoid redundant cheerio.load)
					const capybaraHint = detectCapybaraMicrosite(html, effectiveUrl, $);
					let draft = null;
					if (capybaraHint) {
						const capybaraData = await fetchCapybaraJobAd(capybaraHint, limiter, widgetConfigCache);
						if (capybaraData) {
							draft = extractCapybaraJobDetail(capybaraData.jobAd, effectiveUrl, {
								cardFallback: userData.cardFallback,
								extractContacts: input.extractContacts,
								replyPath: capybaraData.replyPath,
								nowMs,
							});
						} else {
							counters.warnings.push(
								`Capybara GraphQL enrichment failed for ${effectiveUrl}; falling back to HTML snippet.`,
							);
						}
					}

					if (!draft) {
						draft = extractJobDetail(html, effectiveUrl, {
							cardFallback: userData.cardFallback,
							extractContacts: input.extractContacts,
							nowMs,
							preloadedDom: $,
						});
					}

					if (input.followExternalAts && draft.externalAtsUrl) {
						const extCheck = await Effect.runPromise(
							Effect.result(
								assertSafeTargetUrlEffect(draft.externalAtsUrl, { allowExternalHosts: true }),
							),
						);
						if (extCheck._tag === 'Failure') {
							counters.securityBlockedUrls += 1;
							counters.warnings.push(
								`Blocked external ATS URL (${draft.externalAtsUrl}): ${extCheck.failure.reason}`,
							);
						} else {
							const extHtml = await fetchExternalAtsSafely(draft.externalAtsUrl, limiter);
							if (extHtml) {
								counters.externalAtsVisited += 1;
								const extDraft = extractJobDetail(extHtml, draft.externalAtsUrl, {
									cardFallback: userData.cardFallback,
									extractContacts: input.extractContacts,
									nowMs,
								});
								draft = mergeExternalAtsEnrichment(draft, extDraft);
							}
						}
					}

					const normalized = composeNormalizedJobRecord(draft, scrapedAt);
					await Effect.runPromise(
						finalizeRecordEffect(
							normalized,
							input,
							records,
							counters,
							options.onRecord,
							nowMs,
						).pipe(
							Effect.provide(
								Layer.merge(
									Layer.succeed(DeduplicationStore, dedup),
									Layer.succeed(ChargeMeter, meter),
								),
							),
						),
					);
					emitProgress(`Scraping job details (${records.length}/${input.maxItems})`);
					if (
						!canAcceptRecord(
							records.length,
							input.maxItems,
							await Effect.runPromise(meter.isLimitReached()),
						)
					) {
						crawler.stop();
					}
				},
				failedRequestHandler({ request }, error) {
					counters.warnings.push(
						`Request failed after retries (${request.url}): ${error instanceof Error ? error.message : String(error)}`,
					);
				},
			});

			try {
				await crawler.run(safeSeeds);
			} finally {
				await requestQueue.drop().catch(() => undefined);
			}
		};

		// Audit raw startUrls against SSRF/host policy so blocked URLs are always reflected in telemetry
		for (const rawStartUrl of input.startUrls) {
			const startCheck = yield* Effect.result(
				assertSafeTargetUrlEffect(rawStartUrl, { allowExternalHosts: false }),
			);
			if (startCheck._tag === 'Failure') {
				counters.securityBlockedUrls += 1;
				counters.warnings.push(`Blocked startUrl (${rawStartUrl}): ${startCheck.failure.reason}`);
			}
		}

		const primaryTargets = buildSearchUrls(input);
		yield* Effect.tryPromise({
			try: () => runPhase(primaryTargets),
			catch: (cause) =>
				new CrawlExecutionError({
					message: cause instanceof Error ? cause.message : 'Live crawler execution failed.',
					cause,
				}),
		});

		const limitReached = yield* meter.isLimitReached();
		if (
			!isStartUrlsOnlyInput(input) &&
			canTriggerLanguageFallback(plan.allowFallback, records.length, input.maxItems, limitReached)
		) {
			const alternateTargets = buildSearchUrls(input, plan.alternate);
			if (alternateTargets.length > 0) {
				counters.fallbackLanguageTriggered = true;
				yield* Effect.tryPromise({
					try: () => runPhase(alternateTargets),
					catch: (cause) =>
						new CrawlExecutionError({
							message:
								cause instanceof Error
									? cause.message
									: 'Alternate language fallback crawl failed.',
							cause,
						}),
				});
			}
		}

		return records;
	});
}

export function runJobsCzScrapeEffect(
	rawInput: unknown,
	options: ScrapeExecutionOptions = {},
): Effect.Effect<ScrapeResult, ScraperDomainError> {
	return Effect.gen(function* () {
		const startedAtMs = Date.now();
		const runId = randomUUID().slice(0, 12);
		const mode = options.mode ?? 'fixture';
		const input = yield* parseActorInputEffect(rawInput);

		const primaryCompiled = buildSearchUrls(input).map((t) => t.url);
		const plan = resolveLanguagePlan(input);
		const alternateCompiled = plan.allowFallback
			? buildSearchUrls(input, plan.alternate).map((t) => t.url)
			: [];
		const compiledUrls = Array.from(new Set([...primaryCompiled, ...alternateCompiled]));

		const counters = createInitialCounters();

		const serviceLayer = Layer.mergeAll(
			makeInMemoryDeduplicationLayer(options.initialSeenJobIds ?? []),
			makeChargeMeterLayer({
				enabled: input.enablePayPerEvent,
				maxEventsCap: options.maxPpeEventsCap,
				externalCharge: options.externalCharge,
			}),
			makeFriendlyRateLimiterLayer({
				minDelayMs: mode === 'fixture' ? 0 : input.requestDelayMs,
				jitterRatio: 0.25,
				maxBackoffMs: 30_000,
			}),
		);

		const execution = Effect.gen(function* () {
			const records =
				mode === 'live'
					? yield* runLiveCrawlerEffect(input, options, counters)
					: yield* runFixturePipelineEffect(input, options, counters);

			const meter = yield* ChargeMeter;
			const limiter = yield* FriendlyRateLimiter;
			const ppeCharges = yield* meter.getLedger();
			const limiterStats = yield* limiter.getStats();

			const finishedAtMs = Date.now();
			const telemetry: RunTelemetrySummary = {
				runId,
				mode,
				startedAt: new Date(startedAtMs).toISOString(),
				finishedAt: new Date(finishedAtMs).toISOString(),
				durationMs: Math.max(1, finishedAtMs - startedAtMs),
				pagesCrawled: counters.pagesCrawled,
				jobsDiscovered: counters.jobsDiscovered,
				jobsExtracted: records.length,
				jobsDeduplicated: counters.jobsDeduplicated,
				jobsFilteredOut: counters.jobsFilteredOut,
				filteredOutBreakdown: { ...counters.filteredOutBreakdown },
				externalAtsVisited: counters.externalAtsVisited,
				contactsFound: counters.contactsFound,
				rateLimitEvents: limiterStats.rateLimitEvents,
				securityBlockedUrls: counters.securityBlockedUrls,
				fallbackLanguageTriggered: counters.fallbackLanguageTriggered,
				languageBreakdown: counters.languageBreakdown,
				templateBreakdown: counters.templateBreakdown,
				ppeCharges,
				warnings: counters.warnings,
			};

			return {
				input,
				compiledUrls,
				records,
				telemetry,
			} satisfies ScrapeResult;
		});

		return yield* execution.pipe(Effect.provide(serviceLayer));
	});
}

export async function runJobsCzScrape(
	rawInput: unknown,
	options: ScrapeExecutionOptions = {},
): Promise<ScrapeResult> {
	return Effect.runPromise(runJobsCzScrapeEffect(rawInput, options));
}
