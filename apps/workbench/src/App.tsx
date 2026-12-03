import { createKeyDown, createShortcut } from '@solid-primitives/keyboard';
import { debounce } from '@solid-primitives/scheduled';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/solid-query';
import { Match, Switch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type {
	JobsCzActorInput,
	NormalizedJobRecord,
	RunTelemetrySummary,
} from '@espoem/jobs-cz-actor/contracts';
import type { PraceZaRohemActorInput } from '@espoem/prace-za-rohem-actor/contracts';
import { ApiModulesView } from './workbench/components/ApiModulesView.tsx';
import { DatasetView } from './workbench/components/DatasetView.tsx';
import { DocsView } from './workbench/components/DocsView.tsx';
import { TopBar } from './workbench/components/TopBar.tsx';
import { WorkbenchView } from './workbench/components/WorkbenchView.tsx';
import { readJsonResponse } from './workbench/http.ts';
import {
	type TargetActorId,
	type WorkbenchAction,
	type WorkbenchState,
	createInitialWorkbenchState,
	filterAndSortRecords,
	selectAllRecords,
	selectInspectedRecord,
	workbenchReducer,
} from './workbench/state.ts';

interface StartScrapeResponse {
	readonly jobId: string;
	readonly actorId: TargetActorId;
	readonly status: 'running' | 'succeeded' | 'failed';
	readonly mode: 'fixture' | 'live';
	readonly startedAt: number;
	readonly error?: string;
}

interface ScrapeStatusResponse {
	readonly actorId?: TargetActorId;
	readonly status: 'running' | 'succeeded' | 'failed';
	readonly mode: 'fixture' | 'live';
	readonly startedAt: number;
	readonly phase: string;
	readonly pagesCrawled: number;
	readonly jobsDiscovered: number;
	readonly jobsExtracted: number;
	readonly records: readonly NormalizedJobRecord[];
	readonly telemetry: RunTelemetrySummary | null;
	readonly compiledUrls: readonly string[];
	readonly error: string | null;
}

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			retry: 1,
			refetchOnWindowFocus: false,
		},
	},
});

async function startBackgroundScrape(variables: {
	readonly actorId: TargetActorId;
	readonly mode: 'fixture' | 'live';
	readonly input: JobsCzActorInput | PraceZaRohemActorInput;
}): Promise<StartScrapeResponse> {
	const res = await fetch('/api/scrape/start', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(variables),
	});
	return readJsonResponse<StartScrapeResponse>(res);
}

function WorkbenchShell() {
	const [state, setState] = createSignal<WorkbenchState>(createInitialWorkbenchState());
	const [elapsedSeconds, setElapsedSeconds] = createSignal(0);

	const dispatch = (action: WorkbenchAction) => {
		setState((prev) => workbenchReducer(prev, action));
	};

	const activeView = createMemo(() => state().activeView);
	const allRecords = createMemo(() => selectAllRecords(state()));
	const datasetFilters = createMemo(() => state().datasetFilters);
	const filteredRecords = createMemo(() => filterAndSortRecords(allRecords(), datasetFilters()));
	const inspectedRecord = createMemo(() => selectInspectedRecord(state()));

	let mainEl: HTMLElement | undefined;
	let pollTimerId: number | undefined;
	let elapsedTimerId: number | undefined;

	const stopPolling = () => {
		if (pollTimerId !== undefined) {
			window.clearInterval(pollTimerId);
			pollTimerId = undefined;
		}
		if (elapsedTimerId !== undefined) {
			window.clearInterval(elapsedTimerId);
			elapsedTimerId = undefined;
		}
	};

	onCleanup(stopPolling);

	createEffect(
		() => activeView(),
		() => {
			if (mainEl) {
				mainEl.scrollTop = 0;
			}
		},
	);

	// Debounced live URL preview via @solid-primitives/scheduled
	const triggerUrlCompile = debounce(
		async (actorId: TargetActorId, input: JobsCzActorInput | PraceZaRohemActorInput) => {
			try {
				const res = await fetch('/api/compile-urls', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ actorId, input }),
				});
				if (actorId === 'prace-za-rohem') {
					const data = await readJsonResponse<{
						targets?: readonly { readonly url: string; readonly safe?: boolean }[];
						estimatedNumFound?: number | null;
						warning?: string | null;
						error?: string;
					}>(res);
					dispatch({
						type: 'SET_PZR_COMPILED_PREVIEW',
						urls: (data.targets ?? []).map((t) => t.url),
						estimatedNumFound: data.estimatedNumFound ?? null,
						warning: data.warning ?? null,
						error: null,
					});
					return;
				}

				const data = await readJsonResponse<{
					targets?: readonly { readonly url: string; readonly safe?: boolean }[];
					languagePlan?: { readonly primary: 'cs' | 'en'; readonly alternate: 'cs' | 'en' };
					error?: string;
				}>(res);
				dispatch({
					type: 'SET_COMPILED_PREVIEW',
					urls: (data.targets ?? []).map((t) => t.url),
					primaryLanguage: data.languagePlan?.primary ?? 'cs',
					alternateLanguage: data.languagePlan?.alternate ?? 'en',
					error: null,
				});
			} catch (err) {
				const message = err instanceof Error ? err.message : 'Preview request failed.';
				if (actorId === 'prace-za-rohem') {
					dispatch({
						type: 'SET_PZR_COMPILED_PREVIEW',
						urls: [],
						estimatedNumFound: null,
						warning: null,
						error: message,
					});
				} else {
					dispatch({
						type: 'SET_COMPILED_PREVIEW',
						urls: [],
						primaryLanguage: 'cs',
						alternateLanguage: 'en',
						error: message,
					});
				}
			}
		},
		150,
	);

	onCleanup(() => triggerUrlCompile.clear());

	const previewTriggerKey = createMemo(() => ({
		actorId: state().activeActor,
		input: state().input,
	}));

	createEffect(
		() => previewTriggerKey(),
		({ actorId, input }) => {
			triggerUrlCompile(actorId, input);
		},
	);

	const beginStatusPolling = (actorId: TargetActorId, jobId: string, startedAt: number) => {
		stopPolling();
		setElapsedSeconds(0);
		elapsedTimerId = window.setInterval(() => {
			setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
		}, 1000);

		const pollOnce = async () => {
			try {
				const res = await fetch(`/api/scrape/status/${encodeURIComponent(jobId)}`);
				const data = await readJsonResponse<ScrapeStatusResponse>(res);
				const resolvedActor = data.actorId ?? actorId;
				if (data.status === 'running') {
					dispatch({
						type: 'RUN_PROGRESS',
						actorId: resolvedActor,
						phase: data.phase,
						pagesCrawled: data.pagesCrawled,
						jobsDiscovered: data.jobsDiscovered,
						jobsExtracted: data.jobsExtracted,
						records: data.records,
					});
					return;
				}
				stopPolling();
				if (data.status === 'succeeded' && data.telemetry) {
					dispatch({
						type: 'RUN_SUCCEEDED',
						actorId: resolvedActor,
						records: data.records,
						telemetry: data.telemetry,
						compiledUrls: data.compiledUrls,
					});
				} else {
					dispatch({
						type: 'RUN_FAILED',
						actorId: resolvedActor,
						message: data.error ?? 'Scrape execution failed.',
					});
				}
			} catch (err) {
				stopPolling();
				dispatch({
					type: 'RUN_FAILED',
					actorId,
					message: err instanceof Error ? err.message : 'Lost connection while polling scrape job.',
				});
			}
		};

		void pollOnce();
		pollTimerId = window.setInterval(() => {
			void pollOnce();
		}, 450);
	};

	// Non-blocking background extraction trigger managed via TanStack Solid Query v6
	const scrapeMutation = useMutation(() => ({
		mutationFn: startBackgroundScrape,
		onMutate: (vars) => {
			const now = Date.now();
			setElapsedSeconds(0);
			dispatch({ type: 'RUN_STARTED', mode: vars.mode, startedAt: now });
		},
		onSuccess: (data, vars) => {
			beginStatusPolling(data.actorId ?? vars.actorId, data.jobId, data.startedAt);
		},
		onError: (err, vars) => {
			stopPolling();
			dispatch({
				type: 'RUN_FAILED',
				actorId: vars.actorId,
				message: err instanceof Error ? err.message : 'Network error starting extraction.',
			});
		},
	}));

	const handleRunExtraction = () => {
		const current = state();
		if (current.jsonParseError || current.execution.status === 'running') return;
		void scrapeMutation.mutate({
			actorId: current.activeActor,
			mode: current.runMode,
			input: current.input,
		});
	};

	const handleSwitchActor = (actorId: TargetActorId) => {
		if (state().activeActor === actorId) return;
		stopPolling();
		triggerUrlCompile.clear();
		setElapsedSeconds(0);
		dispatch({ type: 'SWITCH_ACTOR', actorId });
	};

	// Keyboard shortcuts powered by @solid-primitives/keyboard
	createKeyDown(
		'Escape',
		() => {
			dispatch({ type: 'CLOSE_INSPECTOR' });
		},
		{ disabled: () => state().inspector.status !== 'open' },
	);

	createShortcut(
		['Alt', 'R'],
		() => {
			handleRunExtraction();
		},
		{ preventDefault: true, ignoreWithinInputs: true },
	);

	return (
		<div
			class="h-screen overflow-hidden flex flex-col"
			style={{
				'background-color': 'var(--wb-bg)',
				color: 'var(--wb-ink)',
				'font-family': 'var(--wb-font-body)',
			}}
		>
			<TopBar
				activeActor={state().activeActor}
				activeView={state().activeView}
				recordCount={allRecords().length}
				execution={state().execution}
				elapsedSeconds={elapsedSeconds()}
				onSwitchActor={handleSwitchActor}
				onNavigate={(view) => dispatch({ type: 'NAVIGATE', view })}
				onRunExtraction={handleRunExtraction}
			/>

			<main
				ref={(el) => {
					mainEl = el;
				}}
				class="flex-1 min-w-0 overflow-y-auto"
			>
				<Switch>
					<Match when={state().activeView === 'workbench'}>
						<WorkbenchView
							state={state()}
							elapsedSeconds={elapsedSeconds()}
							onPatchInput={(patch) => dispatch({ type: 'PATCH_INPUT', patch })}
							onPatchPzrInput={(patch) => dispatch({ type: 'PATCH_PZR_INPUT', patch })}
							onSetEditorMode={(mode) => dispatch({ type: 'SET_EDITOR_MODE', mode })}
							onUpdateRawJson={(text) => dispatch({ type: 'UPDATE_RAW_JSON', text })}
							onSetRunMode={(mode) => dispatch({ type: 'SET_RUN_MODE', mode })}
							onResetInput={() => dispatch({ type: 'RESET_INPUT' })}
							onRunExtraction={handleRunExtraction}
							onOpenDataset={() => dispatch({ type: 'NAVIGATE', view: 'dataset' })}
						/>
					</Match>

					<Match when={state().activeView === 'dataset'}>
						<DatasetView
							records={filteredRecords()}
							totalCount={allRecords().length}
							filters={state().datasetFilters}
							inspector={state().inspector}
							inspectedRecord={inspectedRecord()}
							onPatchFilters={(patch) => dispatch({ type: 'PATCH_DATASET_FILTERS', patch })}
							onClearDataset={() => dispatch({ type: 'CLEAR_DATASET' })}
							onOpenInspector={(jobId) => dispatch({ type: 'OPEN_INSPECTOR', jobId })}
							onSetInspectorTab={(tab) => dispatch({ type: 'SET_INSPECTOR_TAB', tab })}
							onCloseInspector={() => dispatch({ type: 'CLOSE_INSPECTOR' })}
							onGoToWorkbench={() => dispatch({ type: 'NAVIGATE', view: 'workbench' })}
						/>
					</Match>

					<Match when={state().activeView === 'api-modules'}>
						<ApiModulesView />
					</Match>

					<Match when={state().activeView === 'architecture'}>
						<DocsView
							mode="architecture"
							activeDocSlug={state().activeDocSlug}
							posture="dark"
							onSelectSlug={(slug) => dispatch({ type: 'SELECT_DOC_SLUG', slug })}
						/>
					</Match>

					<Match when={state().activeView === 'docs'}>
						<DocsView
							mode="docs"
							activeDocSlug={state().activeDocSlug}
							posture="dark"
							onSelectSlug={(slug) => dispatch({ type: 'SELECT_DOC_SLUG', slug })}
						/>
					</Match>
				</Switch>
			</main>
		</div>
	);
}

export default function App() {
	return (
		<QueryClientProvider client={queryClient}>
			<WorkbenchShell />
		</QueryClientProvider>
	);
}
