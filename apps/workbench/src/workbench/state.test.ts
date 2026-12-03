import { describe, expect, it } from 'vite-plus/test';
import { runJobsCzScrape } from '@espoem/jobs-cz-actor';
import type { NormalizedJobRecord } from '@espoem/jobs-cz-actor/contracts';
import { DEFAULT_PZR_ACTOR_INPUT, runPraceZaRohemScrape } from '@espoem/prace-za-rohem-actor';
import {
	DEFAULT_JOBS_CZ_PREVIEW,
	DEFAULT_PZR_PREVIEW,
	INITIAL_DATASET_FILTERS,
	adaptPzrRecordToWorkbenchRecord,
	adaptPzrTelemetryToWorkbenchTelemetry,
	createInitialWorkbenchState,
	effectiveUpdatedAt,
	formatSalaryPeriodSuffix,
	normalizedMonthlySalary,
	selectAllRecords,
	selectFilteredRecords,
	selectInspectedRecord,
	sortByToTableSorting,
	tableSortingToSortBy,
	workbenchReducer,
} from './state.ts';

describe('Workbench Explicit State Machine', () => {
	it('navigates cleanly across top-level views without sidebar or prototype state', () => {
		let state = createInitialWorkbenchState();
		expect(state.activeView).toBe('workbench');

		for (const view of ['dataset', 'api-modules', 'architecture', 'docs', 'workbench'] as const) {
			state = workbenchReducer(state, { type: 'NAVIGATE', view });
			expect(state.activeView).toBe(view);
		}
	});

	it('keeps form input and raw JSON draft synchronized without implicit state', () => {
		let state = createInitialWorkbenchState();
		state = workbenchReducer(state, {
			type: 'PATCH_INPUT',
			patch: { searchQueries: ['Rust', 'TypeScript'], languageMutation: 'en' },
		});
		expect(state.input.searchQueries).toEqual(['Rust', 'TypeScript']);
		expect(state.rawJsonDraft).toMatch(/"languageMutation": "en"/);

		state = workbenchReducer(state, { type: 'UPDATE_RAW_JSON', text: '{ invalid json' });
		expect(state.jsonParseError).not.toBeNull();

		state = workbenchReducer(state, {
			type: 'UPDATE_RAW_JSON',
			text: JSON.stringify({ searchQueries: ['Python'], locations: ['Brno'] }),
		});
		expect(state.jsonParseError).toBeNull();
		expect(state.input.locations).toEqual(['Brno']);
	});

	it('transitions run lifecycle, streaming progress, filtering, and inspector drawer cleanly', async () => {
		const result = await runJobsCzScrape({ searchQueries: ['TypeScript'], locations: ['Praha'] });
		let state = createInitialWorkbenchState();

		state = workbenchReducer(state, { type: 'RUN_STARTED', mode: 'fixture', startedAt: 1000 });
		expect(state.execution.status).toBe('running');

		state = workbenchReducer(state, {
			type: 'RUN_PROGRESS',
			phase: 'Scraping job details (2/6)',
			pagesCrawled: 3,
			jobsDiscovered: 6,
			jobsExtracted: 2,
			records: result.records.slice(0, 2),
		});
		expect(state.execution.status).toBe('running');
		expect(selectFilteredRecords(state)).toHaveLength(2);

		state = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			records: result.records,
			telemetry: result.telemetry,
			compiledUrls: result.compiledUrls,
		});
		expect(state.execution.status).toBe('succeeded');

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { language: 'en' },
		});
		const englishOnly = selectFilteredRecords(state);
		expect(englishOnly).toHaveLength(2);

		state = workbenchReducer(state, { type: 'OPEN_INSPECTOR', jobId: englishOnly[0].jobId });
		expect(selectInspectedRecord(state)?.jobId).toBe(englishOnly[0].jobId);

		state = workbenchReducer(state, { type: 'NAVIGATE', view: 'workbench' });
		expect(state.inspector.status).toBe('closed');

		state = workbenchReducer(state, { type: 'CLEAR_DATASET' });
		expect(state.execution.status).toBe('idle');
	});

	it('normalizes monthly salary for USD, day, year, and hour consistently and formats period suffixes', () => {
		const baseRecord: NormalizedJobRecord = {
			jobId: '1',
			url: 'https://www.jobs.cz/rpd/1/',
			canonicalUrl: 'https://www.jobs.cz/rpd/1/',
			applyUrl: 'https://www.jobs.cz/rpd/1/',
			title: 'Engineer',
			company: 'Acme',
			companyUrl: null,
			location: 'Praha',
			localityRegion: null,
			workMode: 'hybrid',
			employmentTypes: [],
			salaryRaw: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			publishedAt: null,
			updatedAt: null,
			publishedRelativeRaw: null,
			validThrough: null,
			status: 'active',
			descriptionText: 'Desc',
			benefits: [],
			requiredLanguages: [],
			requiredEducation: null,
			categories: [],
			contactEmails: [],
			contactPhones: [],
			contactName: null,
			isExternalAts: false,
			sourceTemplate: 'jobs-standard',
			languageMutation: 'cs',
			latitude: null,
			longitude: null,
			scrapedAt: '2026-01-01T00:00:00.000Z',
		};

		expect(normalizedMonthlySalary(baseRecord)).toBe(-1);
		expect(
			normalizedMonthlySalary({
				...baseRecord,
				salaryMin: 4000,
				salaryMax: 5000,
				salaryCurrency: 'USD',
				salaryPeriod: 'month',
			}),
		).toBe(5000 * 23);
		expect(
			normalizedMonthlySalary({
				...baseRecord,
				salaryMin: 5000,
				salaryMax: 5000,
				salaryCurrency: 'CZK',
				salaryPeriod: 'day',
			}),
		).toBe(5000 * 21);
		expect(
			normalizedMonthlySalary({
				...baseRecord,
				salaryMin: 1_200_000,
				salaryMax: 1_200_000,
				salaryCurrency: 'CZK',
				salaryPeriod: 'year',
			}),
		).toBe(100_000);
		expect(
			normalizedMonthlySalary({
				...baseRecord,
				salaryMin: 50,
				salaryMax: 50,
				salaryCurrency: 'EUR',
				salaryPeriod: 'hour',
			}),
		).toBe(50 * 25 * 168);

		expect(formatSalaryPeriodSuffix('hour')).toBe('/hr');
		expect(formatSalaryPeriodSuffix('day')).toBe('/day');
		expect(formatSalaryPeriodSuffix('month')).toBe('/mo');
		expect(formatSalaryPeriodSuffix('year')).toBe('/yr');
		expect(formatSalaryPeriodSuffix(null)).toBe('/mo');
	});

	it('persists dataset table sorting across view switches', () => {
		let state = createInitialWorkbenchState();
		expect(sortByToTableSorting(state.datasetFilters.sortBy)).toEqual([
			{ id: 'salary', desc: true },
		]);

		const nextSortBy = tableSortingToSortBy([{ id: 'location', desc: false }]);
		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: nextSortBy },
		});
		state = workbenchReducer(state, { type: 'NAVIGATE', view: 'workbench' });
		state = workbenchReducer(state, { type: 'NAVIGATE', view: 'dataset' });

		expect(state.datasetFilters.sortBy).toBe('locationAsc');
		expect(sortByToTableSorting(state.datasetFilters.sortBy)).toEqual([
			{ id: 'location', desc: false },
		]);
	});

	it('reorders records when switching sortBy from salaryDesc to publishedDesc, publishedAsc, and titleAsc', () => {
		const baseRecord: NormalizedJobRecord = {
			jobId: '1',
			url: 'https://www.jobs.cz/rpd/1/',
			canonicalUrl: 'https://www.jobs.cz/rpd/1/',
			applyUrl: 'https://www.jobs.cz/rpd/1/',
			title: 'Engineer',
			company: 'Acme',
			companyUrl: null,
			location: 'Praha',
			localityRegion: null,
			workMode: 'hybrid',
			employmentTypes: [],
			salaryRaw: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			publishedAt: null,
			updatedAt: null,
			publishedRelativeRaw: null,
			validThrough: null,
			status: 'active',
			descriptionText: 'Desc',
			benefits: [],
			requiredLanguages: [],
			requiredEducation: null,
			categories: [],
			contactEmails: [],
			contactPhones: [],
			contactName: null,
			isExternalAts: false,
			sourceTemplate: 'jobs-standard',
			languageMutation: 'cs',
			latitude: null,
			longitude: null,
			scrapedAt: '2026-01-01T00:00:00.000Z',
		};

		const records: NormalizedJobRecord[] = [
			{
				...baseRecord,
				jobId: 'high-old',
				title: 'Zebra Architect',
				salaryMin: 120_000,
				salaryMax: 150_000,
				salaryCurrency: 'CZK',
				salaryPeriod: 'month',
				publishedAt: '2026-01-05T08:00:00.000Z',
			},
			{
				...baseRecord,
				jobId: 'none-new',
				title: 'Alpha Developer',
				salaryMin: null,
				salaryMax: null,
				publishedAt: '2026-02-20T08:00:00.000Z',
			},
			{
				...baseRecord,
				jobId: 'mid-mid',
				title: 'Middle Engineer',
				salaryMin: 80_000,
				salaryMax: 90_000,
				salaryCurrency: 'CZK',
				salaryPeriod: 'month',
				publishedAt: '2026-01-20T08:00:00.000Z',
			},
		];

		let state = createInitialWorkbenchState();
		state = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			records,
			telemetry: {
				runId: 'test',
				mode: 'fixture',
				startedAt: '2026-01-01T00:00:00.000Z',
				finishedAt: '2026-01-01T00:00:01.000Z',
				durationMs: 1000,
				pagesCrawled: 1,
				jobsDiscovered: 3,
				jobsExtracted: 3,
				jobsDeduplicated: 0,
				jobsFilteredOut: 0,
				externalAtsVisited: 0,
				contactsFound: 0,
				rateLimitEvents: 0,
				securityBlockedUrls: 0,
				fallbackLanguageTriggered: false,
				templateBreakdown: {
					'json-ld': 0,
					'jobs-standard': 3,
					'branded-microsite': 0,
					'external-ats': 0,
				},
				languageBreakdown: { cs: 3, en: 0 },
				ppeCharges: { enabled: false, limitReached: false, events: {}, totalEvents: 0 },
				warnings: [],
			},
			compiledUrls: [],
		});

		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'high-old',
			'mid-mid',
			'none-new',
		]);

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: 'publishedDesc' },
		});
		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'none-new',
			'mid-mid',
			'high-old',
		]);

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: 'publishedAsc' },
		});
		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'high-old',
			'mid-mid',
			'none-new',
		]);

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: 'titleAsc' },
		});
		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'none-new',
			'mid-mid',
			'high-old',
		]);
	});

	it('orders activityDesc by updatedAt ?? publishedAt while publishedDesc uses publishedAt strictly', () => {
		const baseRecord: NormalizedJobRecord = {
			jobId: '1',
			url: 'https://www.jobs.cz/rpd/1/',
			canonicalUrl: 'https://www.jobs.cz/rpd/1/',
			applyUrl: 'https://www.jobs.cz/rpd/1/',
			title: 'Engineer',
			company: 'Acme',
			companyUrl: null,
			location: 'Praha',
			localityRegion: null,
			workMode: 'hybrid',
			employmentTypes: [],
			salaryRaw: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
			publishedAt: null,
			updatedAt: null,
			publishedRelativeRaw: null,
			validThrough: null,
			status: 'active',
			descriptionText: 'Desc',
			benefits: [],
			requiredLanguages: [],
			requiredEducation: null,
			categories: [],
			contactEmails: [],
			contactPhones: [],
			contactName: null,
			isExternalAts: false,
			sourceTemplate: 'jobs-standard',
			languageMutation: 'cs',
			latitude: null,
			longitude: null,
			scrapedAt: '2026-01-01T00:00:00.000Z',
		};

		const records: NormalizedJobRecord[] = [
			{
				...baseRecord,
				jobId: 'old-refreshed',
				publishedAt: '2026-01-05T08:00:00.000Z',
				updatedAt: '2026-03-01T08:00:00.000Z',
				scrapedAt: '2026-02-01T00:00:00.000Z',
			},
			{
				...baseRecord,
				jobId: 'newer-unupdated',
				publishedAt: '2026-02-20T08:00:00.000Z',
				updatedAt: null,
				scrapedAt: '2026-02-01T00:00:00.000Z',
			},
			{
				...baseRecord,
				jobId: 'updated-only',
				publishedAt: null,
				updatedAt: '2026-02-25T08:00:00.000Z',
				scrapedAt: '2026-02-01T00:00:00.000Z',
			},
			{
				...baseRecord,
				jobId: 'scraped-fallback',
				publishedAt: null,
				updatedAt: null,
				scrapedAt: '2026-02-22T00:00:00.000Z',
			},
		];

		expect(effectiveUpdatedAt(records[0])).toBe('2026-03-01T08:00:00.000Z');
		expect(effectiveUpdatedAt(records[1])).toBe('2026-02-20T08:00:00.000Z');
		expect(effectiveUpdatedAt(records[3])).toBe('2026-02-22T00:00:00.000Z');

		let state = createInitialWorkbenchState();
		state = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			records,
			telemetry: {
				runId: 'test',
				mode: 'fixture',
				startedAt: '2026-01-01T00:00:00.000Z',
				finishedAt: '2026-01-01T00:00:01.000Z',
				durationMs: 1000,
				pagesCrawled: 1,
				jobsDiscovered: 4,
				jobsExtracted: 4,
				jobsDeduplicated: 0,
				jobsFilteredOut: 0,
				externalAtsVisited: 0,
				contactsFound: 0,
				rateLimitEvents: 0,
				securityBlockedUrls: 0,
				fallbackLanguageTriggered: false,
				templateBreakdown: {
					'json-ld': 0,
					'jobs-standard': 4,
					'branded-microsite': 0,
					'external-ats': 0,
				},
				languageBreakdown: { cs: 4, en: 0 },
				ppeCharges: { enabled: false, limitReached: false, events: {}, totalEvents: 0 },
				warnings: [],
			},
			compiledUrls: [],
		});

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: 'activityDesc' },
		});
		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'old-refreshed',
			'updated-only',
			'scraped-fallback',
			'newer-unupdated',
		]);

		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { sortBy: 'publishedDesc' },
		});
		expect(selectFilteredRecords(state).map((r) => r.jobId)).toEqual([
			'newer-unupdated',
			'old-refreshed',
			'updated-only',
			'scraped-fallback',
		]);
	});

	it('resets execution, inspector, preview, jsonParseError, and runMode on SWITCH_ACTOR with zero cross-actor bleed', async () => {
		const jobsResult = await runJobsCzScrape({
			searchQueries: ['TypeScript'],
			locations: ['Praha'],
		});
		let state = createInitialWorkbenchState();
		expect(state.activeActor).toBe('jobs-cz');
		expect(state.runMode).toBe('fixture');

		state = workbenchReducer(state, { type: 'SET_RUN_MODE', mode: 'live' });
		state = workbenchReducer(state, { type: 'UPDATE_RAW_JSON', text: '{ broken json' });
		state = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			actorId: 'jobs-cz',
			records: jobsResult.records,
			telemetry: jobsResult.telemetry,
			compiledUrls: jobsResult.compiledUrls,
		});
		state = workbenchReducer(state, { type: 'OPEN_INSPECTOR', jobId: jobsResult.records[0].jobId });
		state = workbenchReducer(state, {
			type: 'PATCH_DATASET_FILTERS',
			patch: { search: 'TypeScript', contactsOnly: true },
		});

		expect(state.execution.status).toBe('succeeded');
		expect(state.inspector.status).toBe('open');
		expect(state.jsonParseError).not.toBeNull();
		expect(state.runMode).toBe('live');

		// Switch from jobs-cz -> prace-za-rohem
		state = workbenchReducer(state, { type: 'SWITCH_ACTOR', actorId: 'prace-za-rohem' });
		expect(state.activeActor).toBe('prace-za-rohem');
		expect(state.execution).toEqual({ status: 'idle' });
		expect(state.inspector).toEqual({ status: 'closed' });
		expect(state.compiledPreview).toEqual(DEFAULT_PZR_PREVIEW);
		expect(state.jsonParseError).toBeNull();
		expect(state.runMode).toBe('fixture');
		expect(state.datasetFilters).toEqual(INITIAL_DATASET_FILTERS);
		expect(selectAllRecords(state)).toHaveLength(0);
		expect(state.input).toEqual(DEFAULT_PZR_ACTOR_INPUT);

		// Switching to the same actor is a no-op
		const sameActorRef = workbenchReducer(state, {
			type: 'SWITCH_ACTOR',
			actorId: 'prace-za-rohem',
		});
		expect(sameActorRef).toBe(state);

		// Late jobs-cz async responses are ignored while prace-za-rohem is active
		const afterStalePreview = workbenchReducer(state, {
			type: 'SET_COMPILED_PREVIEW',
			urls: ['https://www.jobs.cz/prace/praha/'],
			primaryLanguage: 'cs',
			alternateLanguage: 'en',
			error: null,
		});
		expect(afterStalePreview).toBe(state);

		const afterStaleRun = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			actorId: 'jobs-cz',
			records: jobsResult.records,
			telemetry: jobsResult.telemetry,
			compiledUrls: jobsResult.compiledUrls,
		});
		expect(afterStaleRun).toBe(state);

		// Patch Práce za Rohem input and verify pagination ceiling preview
		state = workbenchReducer(state, {
			type: 'PATCH_PZR_INPUT',
			patch: {
				regions: ['hlavni-mesto-praha'],
				radiusKm: 35,
				extractContacts: true,
				includeCompanyInfo: true,
				includeEmployerRating: true,
				maxItems: 6000,
			},
		});
		expect(state.activeActor).toBe('prace-za-rohem');
		if (state.activeActor === 'prace-za-rohem') {
			expect(state.input.radiusKm).toBe(35);
			expect(state.input.extractContacts).toBe(true);
		}

		state = workbenchReducer(state, {
			type: 'SET_PZR_COMPILED_PREVIEW',
			urls: [
				'https://www.pracezarohem.cz/backend-api/web/search/for_web?language=cs&start=0&limit=50',
			],
			estimatedNumFound: 6000,
			warning: 'Pagination ceiling exceeded',
			error: null,
		});
		expect(state.compiledPreview.actorId).toBe('prace-za-rohem');
		if (state.compiledPreview.actorId === 'prace-za-rohem') {
			expect(state.compiledPreview.exceedsPaginationCeiling).toBe(true);
			expect(state.compiledPreview.warning).toBe('Pagination ceiling exceeded');
		}

		// Enable partitionByRegion -> ceiling warning clears
		state = workbenchReducer(state, {
			type: 'PATCH_PZR_INPUT',
			patch: { partitionByRegion: true },
		});
		state = workbenchReducer(state, {
			type: 'SET_PZR_COMPILED_PREVIEW',
			urls: [
				'https://www.pracezarohem.cz/backend-api/web/search/for_web?language=cs&start=0&limit=50',
			],
			estimatedNumFound: 6000,
			warning: null,
			error: null,
		});
		if (state.compiledPreview.actorId === 'prace-za-rohem') {
			expect(state.compiledPreview.exceedsPaginationCeiling).toBe(false);
		}

		// Switch back to jobs-cz -> clean reset
		state = workbenchReducer(state, { type: 'SWITCH_ACTOR', actorId: 'jobs-cz' });
		expect(state.activeActor).toBe('jobs-cz');
		expect(state.execution).toEqual({ status: 'idle' });
		expect(state.inspector).toEqual({ status: 'closed' });
		expect(state.compiledPreview).toEqual(DEFAULT_JOBS_CZ_PREVIEW);
		expect(state.jsonParseError).toBeNull();
		expect(state.runMode).toBe('fixture');
	});

	it('adapts Práce za Rohem fixture records and telemetry for Workbench dataset inspection', async () => {
		const pzrResult = await runPraceZaRohemScrape(
			{ ...DEFAULT_PZR_ACTOR_INPUT, extractContacts: true },
			{ mode: 'fixture', sleepImpl: async () => {} },
		);
		expect(pzrResult.records.length).toBeGreaterThan(0);

		const adaptedRecords = pzrResult.records.map(adaptPzrRecordToWorkbenchRecord);
		const adaptedTelemetry = adaptPzrTelemetryToWorkbenchTelemetry(pzrResult.telemetry, 1);

		let state = createInitialWorkbenchState('prace-za-rohem');
		state = workbenchReducer(state, {
			type: 'RUN_SUCCEEDED',
			actorId: 'prace-za-rohem',
			records: adaptedRecords,
			telemetry: adaptedTelemetry,
			compiledUrls: pzrResult.compiledUrls,
		});
		expect(selectAllRecords(state)).toHaveLength(pzrResult.records.length);
		expect(adaptedRecords[0].languageMutation).toBe('cs');
		expect(adaptedTelemetry.jobsExtracted).toBe(pzrResult.records.length);
	});
});
