import { For, Match, Show, Switch } from 'solid-js';
import type { ActiveView, ExecutionState, TargetActorId } from '../state.ts';
import { IconPlay } from './Icons.tsx';

interface TopBarProps {
	readonly activeActor: TargetActorId;
	readonly activeView: ActiveView;
	readonly recordCount: number;
	readonly execution: ExecutionState;
	readonly elapsedSeconds: number;
	readonly onSwitchActor: (actorId: TargetActorId) => void;
	readonly onNavigate: (view: ActiveView) => void;
	readonly onRunExtraction: () => void;
}

const ACTOR_OPTIONS: readonly {
	readonly id: TargetActorId;
	readonly label: string;
	readonly badge: string;
}[] = [
	{ id: 'jobs-cz', label: 'Jobs.cz', badge: 'JC' },
	{ id: 'prace-za-rohem', label: 'Práce za Rohem', badge: 'PR' },
];

const TOP_NAV: readonly { readonly id: ActiveView; readonly label: string }[] = [
	{ id: 'workbench', label: 'Workbench' },
	{ id: 'dataset', label: 'Dataset' },
	{ id: 'api-modules', label: 'API' },
	{ id: 'architecture', label: 'Architecture' },
	{ id: 'docs', label: 'Docs' },
];

export function TopBar(props: TopBarProps) {
	const isRunning = () => props.execution.status === 'running';
	const activeActorOption = () =>
		ACTOR_OPTIONS.find((option) => option.id === props.activeActor) ?? ACTOR_OPTIONS[0];

	const handleActorKeyDown = (event: KeyboardEvent, currentIndex: number) => {
		if (
			event.key !== 'ArrowRight' &&
			event.key !== 'ArrowLeft' &&
			event.key !== 'Home' &&
			event.key !== 'End'
		) {
			return;
		}
		event.preventDefault();
		let nextIndex = currentIndex;
		if (event.key === 'ArrowRight') {
			nextIndex = (currentIndex + 1) % ACTOR_OPTIONS.length;
		} else if (event.key === 'ArrowLeft') {
			nextIndex = (currentIndex - 1 + ACTOR_OPTIONS.length) % ACTOR_OPTIONS.length;
		} else if (event.key === 'Home') {
			nextIndex = 0;
		} else if (event.key === 'End') {
			nextIndex = ACTOR_OPTIONS.length - 1;
		}
		const target = ACTOR_OPTIONS[nextIndex];
		if (target) {
			props.onSwitchActor(target.id);
			const nextButton = document.getElementById(`actor-switch-${target.id}`);
			nextButton?.focus();
		}
	};

	return (
		<header
			class="h-14 shrink-0 border-b flex items-center justify-between px-4 lg:px-6 gap-4"
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
			}}
		>
			<div class="flex items-center gap-3 min-w-0 shrink-0">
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
						{activeActorOption().badge}
					</span>
					<span
						class="text-[19px] uppercase tracking-wider font-semibold whitespace-nowrap hidden md:inline"
						style={{
							'font-family': 'var(--wb-font-display)',
							color: 'var(--wb-ink)',
						}}
					>
						{activeActorOption().label} Workbench
					</span>
				</div>

				<div
					role="radiogroup"
					aria-label="Target Apify Actor"
					class="inline-flex items-center border p-0.5 shrink-0"
					style={{
						'border-color': 'var(--wb-border)',
						'background-color': 'var(--wb-bg)',
						'border-radius': 'var(--wb-radius)',
					}}
					data-test="actor-switcher"
				>
					<For each={ACTOR_OPTIONS}>
						{(actor, index) => {
							const selected = () => props.activeActor === actor.id;
							return (
								<button
									id={`actor-switch-${actor.id}`}
									type="button"
									role="radio"
									aria-checked={selected() ? 'true' : 'false'}
									tabindex={selected() ? 0 : -1}
									onClick={() => props.onSwitchActor(actor.id)}
									onKeyDown={(e) => handleActorKeyDown(e, index())}
									class="px-2.5 py-1 text-[12px] font-semibold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
									style={{
										'border-radius': 'calc(var(--wb-radius) - 2px)',
										'background-color': selected() ? 'var(--wb-accent)' : 'transparent',
										color: selected() ? 'var(--wb-accent-ink)' : 'var(--wb-ink-muted)',
										'outline-color': 'var(--wb-accent)',
									}}
									data-test={`actor-switch-${actor.id}`}
								>
									{actor.label}
								</button>
							);
						}}
					</For>
				</div>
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
