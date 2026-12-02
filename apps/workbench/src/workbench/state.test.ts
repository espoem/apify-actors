import { describe, expect, it } from 'vite-plus/test';
import { runJobsCzScrape } from '@espoem/jobs-cz-actor';
import {
	createInitialWorkbenchState,
	selectFilteredRecords,
	selectInspectedRecord,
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
});
