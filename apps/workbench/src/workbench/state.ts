import {
	DEFAULT_ACTOR_INPUT,
	type JobsCzActorInput,
	type NormalizedJobRecord,
	type ResolvedLanguage,
	type RunTelemetrySummary,
	type SourceTemplate,
	type WorkMode,
} from '@espoem/jobs-cz-actor/contracts';

export type ActiveView = 'workbench' | 'dataset' | 'api-modules' | 'architecture' | 'docs';

export type DocSlug = 'setup' | 'runbook' | 'security' | 'agents';

export type ExecutionState =
	| { readonly status: 'idle' }
	| {
			readonly status: 'running';
			readonly mode: 'fixture' | 'live';
			readonly startedAt: number;
			readonly phase: string;
			readonly pagesCrawled: number;
			readonly jobsDiscovered: number;
			readonly jobsExtracted: number;
			readonly records: readonly NormalizedJobRecord[];
	  }
	| {
			readonly status: 'succeeded';
			readonly records: readonly NormalizedJobRecord[];
			readonly telemetry: RunTelemetrySummary;
			readonly compiledUrls: readonly string[];
	  }
	| { readonly status: 'failed'; readonly message: string };

export type InspectorState =
	| { readonly status: 'closed' }
	| {
			readonly status: 'open';
			readonly jobId: string;
			readonly tab: 'overview' | 'contacts' | 'json';
	  };

export type DocLoadState =
	| { readonly status: 'idle' }
	| { readonly status: 'loading'; readonly slug: string }
	| {
			readonly status: 'loaded';
			readonly slug: string;
			readonly title: string;
			readonly content: string;
	  }
	| { readonly status: 'error'; readonly slug: string; readonly message: string };

export type DatasetSortBy =
	| 'salaryDesc'
	| 'salaryAsc'
	| 'activityDesc'
	| 'activityAsc'
	| 'publishedDesc'
	| 'publishedAsc'
	| 'titleAsc'
	| 'titleDesc'
	| 'locationAsc'
	| 'locationDesc'
	| 'languageAsc'
	| 'languageDesc'
	| 'contactsDesc'
	| 'contactsAsc';

export interface DatasetFilters {
	readonly search: string;
	readonly workMode: 'all' | WorkMode;
	readonly language: 'all' | ResolvedLanguage;
	readonly template: 'all' | SourceTemplate;
	readonly contactsOnly: boolean;
	readonly sortBy: DatasetSortBy;
}

export interface WorkbenchState {
	readonly activeView: ActiveView;
	readonly input: JobsCzActorInput;
	readonly inputEditorMode: 'form' | 'json';
	readonly rawJsonDraft: string;
	readonly jsonParseError: string | null;
	readonly runMode: 'fixture' | 'live';
	readonly execution: ExecutionState;
	readonly datasetFilters: DatasetFilters;
	readonly inspector: InspectorState;
	readonly activeDocSlug: DocSlug;
	readonly docCache: Readonly<Record<string, DocLoadState>>;
	readonly compiledPreview: {
		readonly urls: readonly string[];
		readonly primaryLanguage: ResolvedLanguage;
		readonly alternateLanguage: ResolvedLanguage;
		readonly error: string | null;
	};
}

export type WorkbenchAction =
	| { readonly type: 'NAVIGATE'; readonly view: ActiveView }
	| { readonly type: 'SET_RUN_MODE'; readonly mode: 'fixture' | 'live' }
	| { readonly type: 'SET_EDITOR_MODE'; readonly mode: 'form' | 'json' }
	| { readonly type: 'PATCH_INPUT'; readonly patch: Partial<JobsCzActorInput> }
	| { readonly type: 'UPDATE_RAW_JSON'; readonly text: string }
	| { readonly type: 'RESET_INPUT' }
	| {
			readonly type: 'SET_COMPILED_PREVIEW';
			readonly urls: readonly string[];
			readonly primaryLanguage: ResolvedLanguage;
			readonly alternateLanguage: ResolvedLanguage;
			readonly error: string | null;
	  }
	| { readonly type: 'RUN_STARTED'; readonly mode: 'fixture' | 'live'; readonly startedAt: number }
	| {
			readonly type: 'RUN_PROGRESS';
			readonly phase: string;
			readonly pagesCrawled: number;
			readonly jobsDiscovered: number;
			readonly jobsExtracted: number;
			readonly records: readonly NormalizedJobRecord[];
	  }
	| {
			readonly type: 'RUN_SUCCEEDED';
			readonly records: readonly NormalizedJobRecord[];
			readonly telemetry: RunTelemetrySummary;
			readonly compiledUrls: readonly string[];
	  }
	| { readonly type: 'RUN_FAILED'; readonly message: string }
	| { readonly type: 'CLEAR_DATASET' }
	| { readonly type: 'PATCH_DATASET_FILTERS'; readonly patch: Partial<DatasetFilters> }
	| { readonly type: 'OPEN_INSPECTOR'; readonly jobId: string }
	| { readonly type: 'SET_INSPECTOR_TAB'; readonly tab: 'overview' | 'contacts' | 'json' }
	| { readonly type: 'CLOSE_INSPECTOR' }
	| { readonly type: 'SELECT_DOC_SLUG'; readonly slug: DocSlug }
	| { readonly type: 'DOC_LOADING'; readonly slug: string }
	| {
			readonly type: 'DOC_LOADED';
			readonly slug: string;
			readonly title: string;
			readonly content: string;
	  }
	| { readonly type: 'DOC_FAILED'; readonly slug: string; readonly message: string };

export const INITIAL_DATASET_FILTERS: DatasetFilters = {
	search: '',
	workMode: 'all',
	language: 'all',
	template: 'all',
	contactsOnly: false,
	sortBy: 'salaryDesc',
};

export function createInitialWorkbenchState(): WorkbenchState {
	return {
		activeView: 'workbench',
		input: DEFAULT_ACTOR_INPUT,
		inputEditorMode: 'form',
		rawJsonDraft: JSON.stringify(DEFAULT_ACTOR_INPUT, null, '\t'),
		jsonParseError: null,
		runMode: 'fixture',
		execution: { status: 'idle' },
		datasetFilters: INITIAL_DATASET_FILTERS,
		inspector: { status: 'closed' },
		activeDocSlug: 'setup',
		docCache: {},
		compiledPreview: {
			urls: [
				'https://www.jobs.cz/prace/praha/?q%5B%5D=TypeScript&locality%5Bradius%5D=20&date=14d&sort=date',
				'https://www.jobs.cz/en/jobs/prague/?q%5B%5D=TypeScript&locality%5Bradius%5D=20&date=14d&sort=date',
			],
			primaryLanguage: 'cs',
			alternateLanguage: 'en',
			error: null,
		},
	};
}

export function workbenchReducer(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
	switch (action.type) {
		case 'NAVIGATE':
			return {
				...state,
				activeView: action.view,
				inspector: action.view === 'dataset' ? state.inspector : { status: 'closed' },
			};

		case 'SET_RUN_MODE':
			return {
				...state,
				runMode: action.mode,
			};

		case 'SET_EDITOR_MODE':
			return {
				...state,
				inputEditorMode: action.mode,
				rawJsonDraft:
					action.mode === 'json' ? JSON.stringify(state.input, null, '\t') : state.rawJsonDraft,
				jsonParseError: null,
			};

		case 'PATCH_INPUT': {
			const nextInput: JobsCzActorInput = { ...state.input, ...action.patch };
			return {
				...state,
				input: nextInput,
				rawJsonDraft: JSON.stringify(nextInput, null, '\t'),
				jsonParseError: null,
			};
		}

		case 'UPDATE_RAW_JSON': {
			try {
				const parsed = JSON.parse(action.text) as Partial<JobsCzActorInput>;
				if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
					return {
						...state,
						rawJsonDraft: action.text,
						jsonParseError: 'JSON payload must be an object.',
					};
				}
				return {
					...state,
					rawJsonDraft: action.text,
					input: { ...DEFAULT_ACTOR_INPUT, ...parsed },
					jsonParseError: null,
				};
			} catch (err) {
				return {
					...state,
					rawJsonDraft: action.text,
					jsonParseError: err instanceof Error ? err.message : 'Invalid JSON syntax.',
				};
			}
		}

		case 'RESET_INPUT':
			return {
				...state,
				input: DEFAULT_ACTOR_INPUT,
				rawJsonDraft: JSON.stringify(DEFAULT_ACTOR_INPUT, null, '\t'),
				jsonParseError: null,
			};

		case 'SET_COMPILED_PREVIEW':
			return {
				...state,
				compiledPreview: {
					urls: action.urls,
					primaryLanguage: action.primaryLanguage,
					alternateLanguage: action.alternateLanguage,
					error: action.error,
				},
			};

		case 'RUN_STARTED': {
			const existingRecords =
				state.execution.status === 'succeeded' || state.execution.status === 'running'
					? state.execution.records
					: [];
			return {
				...state,
				execution: {
					status: 'running',
					mode: action.mode,
					startedAt: action.startedAt,
					phase: action.mode === 'live' ? 'Fetching Jobs.cz search pages' : 'Scraping fixtures',
					pagesCrawled: 0,
					jobsDiscovered: 0,
					jobsExtracted: 0,
					records: existingRecords,
				},
			};
		}

		case 'RUN_PROGRESS': {
			if (state.execution.status !== 'running') return state;
			return {
				...state,
				execution: {
					...state.execution,
					phase: action.phase,
					pagesCrawled: action.pagesCrawled,
					jobsDiscovered: action.jobsDiscovered,
					jobsExtracted: action.jobsExtracted,
					records: action.records.length > 0 ? action.records : state.execution.records,
				},
			};
		}

		case 'RUN_SUCCEEDED':
			return {
				...state,
				execution: {
					status: 'succeeded',
					records: action.records,
					telemetry: action.telemetry,
					compiledUrls: action.compiledUrls,
				},
			};

		case 'RUN_FAILED':
			return {
				...state,
				execution: {
					status: 'failed',
					message: action.message,
				},
			};

		case 'CLEAR_DATASET':
			return {
				...state,
				execution: { status: 'idle' },
				inspector: { status: 'closed' },
				datasetFilters: INITIAL_DATASET_FILTERS,
			};

		case 'PATCH_DATASET_FILTERS':
			return {
				...state,
				datasetFilters: { ...state.datasetFilters, ...action.patch },
			};

		case 'OPEN_INSPECTOR':
			return {
				...state,
				inspector: { status: 'open', jobId: action.jobId, tab: 'overview' },
			};

		case 'SET_INSPECTOR_TAB':
			if (state.inspector.status !== 'open') return state;
			return {
				...state,
				inspector: { ...state.inspector, tab: action.tab },
			};

		case 'CLOSE_INSPECTOR':
			return {
				...state,
				inspector: { status: 'closed' },
			};

		case 'SELECT_DOC_SLUG':
			return {
				...state,
				activeDocSlug: action.slug,
			};

		case 'DOC_LOADING':
			return {
				...state,
				docCache: {
					...state.docCache,
					[action.slug]: { status: 'loading', slug: action.slug },
				},
			};

		case 'DOC_LOADED':
			return {
				...state,
				docCache: {
					...state.docCache,
					[action.slug]: {
						status: 'loaded',
						slug: action.slug,
						title: action.title,
						content: action.content,
					},
				},
			};

		case 'DOC_FAILED':
			return {
				...state,
				docCache: {
					...state.docCache,
					[action.slug]: {
						status: 'error',
						slug: action.slug,
						message: action.message,
					},
				},
			};

		default:
			return state;
	}
}

export function selectAllRecords(state: WorkbenchState): readonly NormalizedJobRecord[] {
	return state.execution.status === 'succeeded' || state.execution.status === 'running'
		? state.execution.records
		: [];
}

const SALARY_PERIOD_SUFFIX: Record<NonNullable<NormalizedJobRecord['salaryPeriod']>, string> = {
	hour: '/hr',
	day: '/day',
	month: '/mo',
	year: '/yr',
};

export function formatSalaryPeriodSuffix(period: NormalizedJobRecord['salaryPeriod']): string {
	return period ? SALARY_PERIOD_SUFFIX[period] : '/mo';
}

export function normalizedMonthlySalary(record: NormalizedJobRecord): number {
	const base = record.salaryMax ?? record.salaryMin;
	if (base === null) return -1;
	const currencyMult =
		record.salaryCurrency === 'EUR' ? 25 : record.salaryCurrency === 'USD' ? 23 : 1;
	const periodMult =
		record.salaryPeriod === 'hour'
			? 168
			: record.salaryPeriod === 'day'
				? 21
				: record.salaryPeriod === 'year'
					? 1 / 12
					: 1;
	return Math.round(base * currencyMult * periodMult);
}

export function effectiveUpdatedAt(record: NormalizedJobRecord): string | null {
	return record.updatedAt ?? record.publishedAt ?? record.scrapedAt ?? null;
}

const SORT_BY_TO_TABLE: Record<DatasetSortBy, { readonly id: string; readonly desc: boolean }> = {
	salaryDesc: { id: 'salary', desc: true },
	salaryAsc: { id: 'salary', desc: false },
	activityDesc: { id: 'updatedAt', desc: true },
	activityAsc: { id: 'updatedAt', desc: false },
	publishedDesc: { id: 'publishedAt', desc: true },
	publishedAsc: { id: 'publishedAt', desc: false },
	titleAsc: { id: 'title', desc: false },
	titleDesc: { id: 'title', desc: true },
	locationAsc: { id: 'location', desc: false },
	locationDesc: { id: 'location', desc: true },
	languageAsc: { id: 'language', desc: false },
	languageDesc: { id: 'language', desc: true },
	contactsDesc: { id: 'contacts', desc: true },
	contactsAsc: { id: 'contacts', desc: false },
};

export function sortByToTableSorting(
	sortBy: DatasetSortBy,
): [{ readonly id: string; readonly desc: boolean }] {
	return [SORT_BY_TO_TABLE[sortBy]];
}

export function tableSortingToSortBy(
	sorting: readonly { readonly id: string; readonly desc: boolean }[],
): DatasetSortBy {
	const first = sorting[0];
	if (!first) return 'salaryDesc';
	for (const [key, value] of Object.entries(SORT_BY_TO_TABLE)) {
		if (value.id === first.id && value.desc === first.desc) {
			return key as DatasetSortBy;
		}
	}
	return 'salaryDesc';
}

export function filterAndSortRecords(
	records: readonly NormalizedJobRecord[],
	filters: DatasetFilters,
): readonly NormalizedJobRecord[] {
	const { search, workMode, language, template, contactsOnly, sortBy } = filters;
	const needle = search.trim().toLowerCase();

	const filtered = records.filter((record) => {
		if (workMode !== 'all' && record.workMode !== workMode) return false;
		if (language !== 'all' && record.languageMutation !== language) return false;
		if (template !== 'all' && record.sourceTemplate !== template) return false;
		if (contactsOnly && record.contactEmails.length === 0 && record.contactPhones.length === 0) {
			return false;
		}
		if (needle) {
			const haystack =
				`${record.title} ${record.company} ${record.location} ${record.jobId} ${record.benefits.join(' ')}`.toLowerCase();
			if (!haystack.includes(needle)) return false;
		}
		return true;
	});

	const { id, desc } = SORT_BY_TO_TABLE[sortBy];
	const dir = desc ? -1 : 1;

	return filtered.toSorted((a, b) => {
		switch (id) {
			case 'salary':
				return (normalizedMonthlySalary(a) - normalizedMonthlySalary(b)) * dir;
			case 'updatedAt':
				return (
					((Date.parse(effectiveUpdatedAt(a) ?? '') || 0) -
						(Date.parse(effectiveUpdatedAt(b) ?? '') || 0)) *
					dir
				);
			case 'publishedAt':
				return (
					((Date.parse(a.publishedAt ?? '') || 0) - (Date.parse(b.publishedAt ?? '') || 0)) * dir
				);
			case 'location':
				return a.location.localeCompare(b.location) * dir;
			case 'language':
				return a.languageMutation.localeCompare(b.languageMutation) * dir;
			case 'contacts':
				return (
					(a.contactEmails.length +
						a.contactPhones.length -
						(b.contactEmails.length + b.contactPhones.length)) *
					dir
				);
			case 'title':
			default:
				return a.title.localeCompare(b.title) * dir;
		}
	});
}

export function selectFilteredRecords(state: WorkbenchState): readonly NormalizedJobRecord[] {
	return filterAndSortRecords(selectAllRecords(state), state.datasetFilters);
}

export function selectInspectedRecord(state: WorkbenchState): NormalizedJobRecord | null {
	const { inspector } = state;
	if (inspector.status !== 'open') return null;
	const records = selectAllRecords(state);
	return records.find((r) => r.jobId === inspector.jobId) ?? null;
}
