import { For, Match, Show, Switch } from 'solid-js';
import type { ActiveView, ExecutionState } from '../state.ts';
import { IconPlay } from './Icons.tsx';

interface TopBarProps {
	readonly activeView: ActiveView;
	readonly recordCount: number;
	readonly execution: ExecutionState;
	readonly elapsedSeconds: number;
	readonly onNavigate: (view: ActiveView) => void;
	readonly onRunExtraction: () => void;
}

const TOP_NAV: readonly { readonly id: ActiveView; readonly label: string }[] = [
	{ id: 'workbench', label: 'Workbench' },
	{ id: 'dataset', label: 'Dataset' },
	{ id: 'api-modules', label: 'API' },
	{ id: 'architecture', label: 'Architecture' },
	{ id: 'docs', label: 'Docs' },
];

export function TopBar(props: TopBarProps) {
	const isRunning = () => props.execution.status === 'running';

	return (
		<header
			class="h-14 shrink-0 border-b flex items-center justify-between px-4 lg:px-6 gap-4"
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
			}}
		>
			<div class="flex items-center gap-2.5 min-w-0 shrink-0">
				<span
					class="w-7 h-7 flex items-center justify-center font-mono text-[12px] font-bold shrink-0"
					style={{
						'background-color': 'var(--wb-accent)',
						color: 'var(--wb-accent-ink)',
						'border-radius': 'var(--wb-radius)',
					}}
					aria-hidden="true"
				>
					JC
				</span>
				<span
					class="text-[19px] uppercase tracking-wider font-semibold whitespace-nowrap"
					style={{
						'font-family': 'var(--wb-font-display)',
						color: 'var(--wb-ink)',
					}}
				>
					Jobs.cz Actor Workbench
				</span>
			</div>

			<nav class="flex items-center gap-1 overflow-x-auto" aria-label="Primary navigation">
				<For each={TOP_NAV}>
					{(item) => {
						const active = () => props.activeView === item.id;
						return (
							<button
								type="button"
								onClick={() => props.onNavigate(item.id)}
								class="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium cursor-pointer whitespace-nowrap shrink-0"
								style={{
									'border-radius': 'var(--wb-radius)',
									color: active() ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
									'background-color': active() ? 'var(--wb-accent-soft)' : 'transparent',
								}}
								aria-current={active() ? 'page' : undefined}
							>
								<span>{item.label}</span>
								<Show when={item.id === 'dataset' && props.recordCount > 0}>
									<span
										class="font-mono text-[11px] tabular-nums"
										style={{ color: active() ? 'var(--wb-accent)' : 'var(--wb-ink-muted)' }}
									>
										{props.recordCount}
									</span>
								</Show>
							</button>
						);
					}}
				</For>
			</nav>

			<div class="flex items-center gap-3 shrink-0">
				<div class="hidden sm:flex items-center">
					<Switch>
						<Match when={props.execution.status === 'running' ? props.execution : null}>
							{(running) => (
								<span
									class="inline-flex items-center gap-2 px-2.5 py-1 text-[12px] font-mono border whitespace-nowrap"
									style={{
										'background-color': 'var(--wb-accent-soft)',
										'border-color': 'var(--wb-accent)',
										color: 'var(--wb-accent)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="scrape-status-running"
								>
									<span
										class="w-2 h-2 rounded-full animate-pulse shrink-0"
										style={{ 'background-color': 'var(--wb-accent)' }}
										aria-hidden="true"
									/>
									<span>
										Scraping · {running().jobsExtracted} jobs ({props.elapsedSeconds}s)
									</span>
								</span>
							)}
						</Match>
						<Match when={props.execution.status === 'succeeded' ? props.execution : null}>
							{(succeeded) => (
								<button
									type="button"
									onClick={() => props.onNavigate('dataset')}
									aria-live="polite"
									class="inline-flex items-center gap-2 px-2.5 py-1 text-[12px] font-mono border whitespace-nowrap cursor-pointer"
									style={{
										'background-color': 'var(--wb-surface-subtle)',
										'border-color': 'var(--wb-border)',
										color: 'var(--wb-success)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="scrape-status-done"
									title="Open extracted dataset"
								>
									<span
										class="w-2 h-2 rounded-full shrink-0"
										style={{ 'background-color': 'var(--wb-success)' }}
										aria-hidden="true"
									/>
									<span>Done scraping · {succeeded().records.length} jobs</span>
								</button>
							)}
						</Match>
						<Match when={props.execution.status === 'failed'}>
							<span
								aria-live="polite"
								class="inline-flex items-center gap-2 px-2.5 py-1 text-[12px] font-mono border whitespace-nowrap"
								style={{
									'background-color': 'var(--wb-surface-subtle)',
									'border-color': 'var(--wb-danger)',
									color: 'var(--wb-danger)',
									'border-radius': 'var(--wb-radius)',
								}}
								data-test="scrape-status-failed"
							>
								Scrape failed
							</span>
						</Match>
					</Switch>
				</div>

				<button
					type="button"
					onClick={() => props.onRunExtraction()}
					disabled={isRunning()}
					class="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold transition-opacity cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
					style={{
						'background-color': 'var(--wb-accent)',
						color: 'var(--wb-accent-ink)',
						'border-radius': 'var(--wb-radius)',
					}}
					title="Run Extraction (Alt+R)"
				>
					<IconPlay class="w-3.5 h-3.5" />
					<span>{isRunning() ? 'Scraping...' : 'Run Extraction'}</span>
				</button>
			</div>
		</header>
	);
}
