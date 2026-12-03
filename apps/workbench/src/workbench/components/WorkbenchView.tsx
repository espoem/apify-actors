import {
	For,
	Match,
	Show,
	Switch,
	createEffect,
	createMemo,
	createSignal,
	untrack,
} from 'solid-js';
import type {
	EducationLevel,
	EmploymentType,
	JobsCzActorInput,
	LanguageMutation,
	SalaryCurrency,
	SortOrder,
	WorkMode,
} from '@espoem/jobs-cz-actor/contracts';
import type { PraceZaRohemActorInput } from '@espoem/prace-za-rohem-actor/contracts';
import type {
	CompiledPreviewState,
	ExecutionState,
	TargetActorId,
	WorkbenchState,
} from '../state.ts';
import { IconArrowRight, IconPlay, IconRotateCcw } from './Icons.tsx';
import { PraceZaRohemForm } from './PraceZaRohemForm.tsx';

interface WorkbenchViewProps {
	readonly state: WorkbenchState;
	readonly elapsedSeconds: number;
	readonly onPatchInput: (patch: Partial<JobsCzActorInput>) => void;
	readonly onPatchPzrInput: (patch: Partial<PraceZaRohemActorInput>) => void;
	readonly onSetEditorMode: (mode: 'form' | 'json') => void;
	readonly onUpdateRawJson: (text: string) => void;
	readonly onSetRunMode: (mode: 'fixture' | 'live') => void;
	readonly onResetInput: () => void;
	readonly onRunExtraction: () => void;
	readonly onOpenDataset: () => void;
}

const WORK_MODE_OPTIONS: readonly { readonly value: WorkMode; readonly label: string }[] = [
	{ value: 'remote', label: 'Remote' },
	{ value: 'hybrid', label: 'Hybrid' },
	{ value: 'on-site', label: 'On-site' },
];

const EMPLOYMENT_OPTIONS: readonly { readonly value: EmploymentType; readonly label: string }[] = [
	{ value: 'full-time', label: 'Full-time (HPP)' },
	{ value: 'part-time', label: 'Part-time' },
	{ value: 'contractor', label: 'Contractor (IČO)' },
	{ value: 'internship', label: 'Internship' },
	{ value: 'temporary', label: 'Temporary / DPP' },
];

const LABEL_STYLE = { color: 'var(--wb-ink-muted)' };
const INPUT_STYLE = {
	'background-color': 'var(--wb-surface)',
	'border-color': 'var(--wb-border)',
	color: 'var(--wb-ink)',
	'border-radius': 'var(--wb-radius)',
};

function toggleArrayValue<T>(list: readonly T[], value: T): T[] {
	return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function parseCommaList(value: string): string[] {
	return value
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

function parseNewlineList(value: string): string[] {
	return value
		.split('\n')
		.map((s) => s.trim())
		.filter(Boolean);
}

function listsEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

/**
 * Preserves raw text (including trailing commas and spaces) while typing
 * so users can naturally enter comma-separated lists without characters being stripped.
 */
function CommaListInput(props: {
	readonly id: string;
	readonly values: readonly string[];
	readonly placeholder: string;
	readonly onChangeList: (items: string[]) => void;
}) {
	const [draft, setDraft] = createSignal(untrack(() => props.values.join(', ')));
	const [focused, setFocused] = createSignal(false);

	createEffect(
		() => ({ values: props.values, isFocused: focused() }),
		({ values, isFocused }) => {
			if (!isFocused && !listsEqual(parseCommaList(untrack(draft)), values)) {
				setDraft(values.join(', '));
			}
		},
	);

	return (
		<input
			id={props.id}
			type="text"
			value={draft()}
			onFocus={() => setFocused(true)}
			onBlur={() => {
				setFocused(false);
				const normalized = parseCommaList(draft());
				setDraft(normalized.join(', '));
				props.onChangeList(normalized);
			}}
			onInput={(e) => {
				const raw = e.currentTarget.value;
				setDraft(raw);
				props.onChangeList(parseCommaList(raw));
			}}
			placeholder={props.placeholder}
			class="wb-input w-full px-3 py-2 text-[13px]"
			style={INPUT_STYLE}
		/>
	);
}

/**
 * Preserves trailing newlines while typing multi-line start URLs.
 */
function NewlineListTextarea(props: {
	readonly id: string;
	readonly values: readonly string[];
	readonly placeholder: string;
	readonly onChangeList: (items: string[]) => void;
}) {
	const [draft, setDraft] = createSignal(untrack(() => props.values.join('\n')));
	const [focused, setFocused] = createSignal(false);

	createEffect(
		() => ({ values: props.values, isFocused: focused() }),
		({ values, isFocused }) => {
			if (!isFocused && !listsEqual(parseNewlineList(untrack(draft)), values)) {
				setDraft(values.join('\n'));
			}
		},
	);

	return (
		<textarea
			id={props.id}
			rows={2}
			value={draft()}
			onFocus={() => setFocused(true)}
			onBlur={() => {
				setFocused(false);
				const normalized = parseNewlineList(draft());
				setDraft(normalized.join('\n'));
				props.onChangeList(normalized);
			}}
			onInput={(e) => {
				const raw = e.currentTarget.value;
				setDraft(raw);
				props.onChangeList(parseNewlineList(raw));
			}}
			placeholder={props.placeholder}
			class="w-full px-3 py-2 text-[12px] font-mono border"
			style={INPUT_STYLE}
		/>
	);
}

function buildMetricsList(execution: ExecutionState, elapsedSeconds: number) {
	if (execution.status === 'running') {
		return [
			{ label: 'Jobs Extracted', value: String(execution.jobsExtracted) },
			{ label: 'Discovered', value: String(execution.jobsDiscovered) },
			{ label: 'Pages Crawled', value: String(execution.pagesCrawled) },
			{ label: 'Transport', value: execution.mode === 'live' ? 'Live' : 'Fixture' },
			{ label: 'Status', value: 'Scraping' },
			{ label: 'Elapsed', value: `${elapsedSeconds}s` },
		];
	}
	if (execution.status !== 'succeeded') {
		return [
			{ label: 'Jobs Extracted', value: '—' },
			{ label: 'Deduplicated', value: '—' },
			{ label: 'Contacts Found', value: '—' },
			{ label: 'ATS Visited', value: '—' },
			{ label: 'PPE Charges', value: '—' },
			{ label: 'Duration', value: '—' },
		];
	}
	const t = execution.telemetry;
	return [
		{ label: 'Jobs Extracted', value: String(t.jobsExtracted) },
		{ label: 'Deduplicated', value: String(t.jobsDeduplicated) },
		{ label: 'Contacts Found', value: String(t.contactsFound) },
		{ label: 'ATS Visited', value: String(t.externalAtsVisited) },
		{ label: 'PPE Charges', value: String(t.ppeCharges.totalEvents) },
		{ label: 'Duration', value: `${t.durationMs} ms` },
	];
}

function WorkbenchHeader(props: {
	readonly activeActor: TargetActorId;
	readonly runMode: 'fixture' | 'live';
	readonly onSetRunMode: (mode: 'fixture' | 'live') => void;
	readonly onResetInput: () => void;
}) {
	const isPzr = () => props.activeActor === 'prace-za-rohem';

	return (
		<div class="flex flex-wrap items-end justify-between gap-4">
			<div class="space-y-1.5">
				<h1
					class="text-3xl font-bold tracking-wide uppercase"
					style={{
						'font-family': 'var(--wb-font-display)',
						'letter-spacing': '0.01em',
						color: 'var(--wb-ink)',
					}}
				>
					{isPzr()
						? 'Práce za Rohem Geo & API Workbench'
						: 'Jobs.cz Actor Input & Extraction Workbench'}
				</h1>
				<p class="text-[14px] max-w-2xl" style={{ color: 'var(--wb-ink-muted)' }}>
					{isPzr()
						? 'Configure Práce za Rohem geo/radius, 14 Czech regions, native filters, and opt-in GDPR/PPE enrichments against /backend-api/web/search/for_web.'
						: 'Configure full Jobs.cz faceted search parameters or direct URLs across Czech and English mutations, preview compiled targets, and execute the Effect v4 pipeline.'}
				</p>
			</div>

			<div class="flex items-center gap-2 shrink-0">
				<div
					class="inline-flex border p-0.5"
					style={{
						'border-color': 'var(--wb-border)',
						'background-color': 'var(--wb-surface)',
						'border-radius': 'var(--wb-radius)',
					}}
					role="group"
					aria-label="Execution transport"
				>
					<button
						type="button"
						onClick={() => props.onSetRunMode('fixture')}
						class="px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors"
						style={{
							'border-radius': 'calc(var(--wb-radius) - 2px)',
							'background-color':
								props.runMode === 'fixture' ? 'var(--wb-accent-soft)' : 'transparent',
							color: props.runMode === 'fixture' ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
						}}
					>
						Fixture Transport
					</button>
					<button
						type="button"
						onClick={() => props.onSetRunMode('live')}
						class="px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors"
						style={{
							'border-radius': 'calc(var(--wb-radius) - 2px)',
							'background-color':
								props.runMode === 'live' ? 'var(--wb-accent-soft)' : 'transparent',
							color: props.runMode === 'live' ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
						}}
					>
						{isPzr() ? 'Live Práce za Rohem API' : 'Live Jobs.cz HTTP'}
					</button>
				</div>

				<button
					type="button"
					onClick={() => props.onResetInput()}
					class="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium border cursor-pointer"
					style={{
						'border-color': 'var(--wb-border)',
						'background-color': 'var(--wb-surface)',
						color: 'var(--wb-ink)',
						'border-radius': 'var(--wb-radius)',
					}}
				>
					<IconRotateCcw class="w-3.5 h-3.5" />
					<span>Reset</span>
				</button>
			</div>
		</div>
	);
}

function InputContractPanel(props: {
	readonly state: WorkbenchState;
	readonly spacious?: boolean;
	readonly onPatchInput: (patch: Partial<JobsCzActorInput>) => void;
	readonly onPatchPzrInput: (patch: Partial<PraceZaRohemActorInput>) => void;
	readonly onSetEditorMode: (mode: 'form' | 'json') => void;
	readonly onUpdateRawJson: (text: string) => void;
}) {
	return (
		<section
			class="border overflow-hidden"
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
				'border-radius': 'var(--wb-radius)',
			}}
		>
			<div
				class={`${props.spacious ? 'px-6 py-4' : 'px-5 py-3'} border-b flex items-center justify-between gap-2`}
				style={{
					'border-color': 'var(--wb-border)',
					'background-color': 'var(--wb-surface-subtle)',
				}}
			>
				<h2
					class="text-[14px] font-semibold"
					style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
				>
					{props.state.activeActor === 'prace-za-rohem'
						? 'Práce za Rohem Input Contract'
						: 'Jobs.cz Input Contract'}
				</h2>
				<div class="flex items-center gap-1">
					<For each={['form', 'json'] as const}>
						{(mode) => (
							<button
								type="button"
								onClick={() => props.onSetEditorMode(mode)}
								class="px-2.5 py-1 text-[12px] font-medium cursor-pointer border"
								style={{
									'border-radius': 'var(--wb-radius)',
									'background-color':
										props.state.inputEditorMode === mode ? 'var(--wb-surface)' : 'transparent',
									'border-color':
										props.state.inputEditorMode === mode ? 'var(--wb-accent)' : 'transparent',
									color:
										props.state.inputEditorMode === mode
											? 'var(--wb-accent)'
											: 'var(--wb-ink-muted)',
								}}
							>
								{mode === 'form' ? 'Form Builder' : 'JSON Payload'}
							</button>
						)}
					</For>
				</div>
			</div>

			<Show
				when={props.state.inputEditorMode === 'form'}
				fallback={
					<div class={props.spacious ? 'p-6 space-y-3' : 'p-5 space-y-3'}>
						<textarea
							value={props.state.rawJsonDraft}
							onInput={(e) => props.onUpdateRawJson(e.currentTarget.value)}
							rows={20}
							spellcheck={false}
							class="wb-input w-full p-3 text-[12px] font-mono leading-relaxed"
							style={INPUT_STYLE}
							aria-label="Actor input JSON"
						/>
						<Show when={props.state.jsonParseError}>
							{(err) => (
								<p class="text-[12px] font-medium" style={{ color: 'var(--wb-danger)' }}>
									JSON validation error: {err()}
								</p>
							)}
						</Show>
					</div>
				}
			>
				<Switch>
					<Match when={props.state.activeActor === 'prace-za-rohem' ? props.state.input : null}>
						{(pzrInput) => (
							<PraceZaRohemForm
								input={pzrInput()}
								spacious={props.spacious}
								onPatchInput={props.onPatchPzrInput}
							/>
						)}
					</Match>
					<Match when={props.state.activeActor === 'jobs-cz' ? props.state.input : null}>
						{(jobsInput) => (
							<JobsCzInputForm
								input={jobsInput()}
								spacious={props.spacious}
								onPatchInput={props.onPatchInput}
							/>
						)}
					</Match>
				</Switch>
			</Show>
		</section>
	);
}

function JobsCzInputForm(props: {
	readonly input: JobsCzActorInput;
	readonly spacious?: boolean;
	readonly onPatchInput: (patch: Partial<JobsCzActorInput>) => void;
}) {
	return (
		<div class={props.spacious ? 'p-6 space-y-6' : 'p-5 space-y-5'}>
			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div class="space-y-1.5">
					<label for="wb-keywords" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Search Queries (comma-separated)
					</label>
					<CommaListInput
						id="wb-keywords"
						values={props.input.searchQueries}
						placeholder="TypeScript, Platform Engineer"
						onChangeList={(searchQueries) => props.onPatchInput({ searchQueries })}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="wb-locations" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Locations (Czech or English slugs)
					</label>
					<CommaListInput
						id="wb-locations"
						values={props.input.locations}
						placeholder="Praha, Brno, Olomouc"
						onChangeList={(locations) => props.onPatchInput({ locations })}
					/>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<div class="space-y-1.5">
					<label for="wb-lang" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Language Mutation
					</label>
					<select
						id="wb-lang"
						value={props.input.languageMutation}
						onChange={(e) =>
							props.onPatchInput({
								languageMutation: e.currentTarget.value as LanguageMutation,
							})
						}
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="auto">Auto (CS + EN)</option>
						<option value="cs">Czech (/prace/)</option>
						<option value="en">English (/en/jobs/)</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="wb-window" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Published Window
					</label>
					<select
						id="wb-window"
						value={String(props.input.publishedWithinDays)}
						onChange={(e) =>
							props.onPatchInput({
								publishedWithinDays: Number(e.currentTarget.value) || 0,
							})
						}
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="0">Any time</option>
						<option value="1">Last 24 hours</option>
						<option value="3">Last 3 days</option>
						<option value="7">Last 7 days</option>
						<option value="14">Last 14 days</option>
						<option value="30">Last 30 days</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="wb-sort" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Search Sort Order
					</label>
					<select
						id="wb-sort"
						value={props.input.sortBy}
						onChange={(e) => props.onPatchInput({ sortBy: e.currentTarget.value as SortOrder })}
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="relevance">Relevance</option>
						<option value="date">Newest first</option>
						<option value="salary">Highest salary</option>
					</select>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-4 gap-4">
				<div class="space-y-1.5">
					<label for="wb-salary" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Min Monthly Salary
					</label>
					<input
						id="wb-salary"
						type="number"
						min={0}
						step={5000}
						value={props.input.salaryMin ?? ''}
						onInput={(e) =>
							props.onPatchInput({
								salaryMin: e.currentTarget.value === '' ? null : Number(e.currentTarget.value),
							})
						}
						placeholder="80000"
						class="w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="wb-currency" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Currency
					</label>
					<select
						id="wb-currency"
						value={props.input.salaryCurrency}
						onChange={(e) =>
							props.onPatchInput({
								salaryCurrency: e.currentTarget.value as SalaryCurrency,
							})
						}
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="CZK">CZK</option>
						<option value="EUR">EUR</option>
						<option value="USD">USD</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="wb-radius" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Radius (km)
					</label>
					<input
						id="wb-radius"
						type="number"
						min={0}
						max={100}
						value={props.input.radiusKm}
						onInput={(e) => props.onPatchInput({ radiusKm: Number(e.currentTarget.value) || 0 })}
						class="w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="wb-max" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Max Items
					</label>
					<input
						id="wb-max"
						type="number"
						min={1}
						max={5000}
						value={props.input.maxItems}
						onInput={(e) =>
							props.onPatchInput({
								maxItems: Math.max(1, Number(e.currentTarget.value) || 1),
							})
						}
						class="w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div class="space-y-1.5">
					<span class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Work Modes
					</span>
					<div class="flex flex-wrap gap-2">
						<For each={WORK_MODE_OPTIONS}>
							{(opt) => {
								const selected = () => props.input.workModes.includes(opt.value);
								return (
									<button
										type="button"
										onClick={() =>
											props.onPatchInput({
												workModes: toggleArrayValue(props.input.workModes, opt.value),
											})
										}
										class="px-2.5 py-1.5 text-[12px] font-medium border cursor-pointer"
										style={{
											'border-radius': 'var(--wb-radius)',
											'background-color': selected() ? 'var(--wb-accent-soft)' : 'transparent',
											'border-color': selected() ? 'var(--wb-accent)' : 'var(--wb-border)',
											color: selected() ? 'var(--wb-accent)' : 'var(--wb-ink)',
										}}
									>
										{opt.label}
									</button>
								);
							}}
						</For>
					</div>
				</div>

				<div class="space-y-1.5">
					<span class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Employment Types
					</span>
					<div class="flex flex-wrap gap-2">
						<For each={EMPLOYMENT_OPTIONS}>
							{(opt) => {
								const selected = () => props.input.employmentTypes.includes(opt.value);
								return (
									<button
										type="button"
										onClick={() =>
											props.onPatchInput({
												employmentTypes: toggleArrayValue(props.input.employmentTypes, opt.value),
											})
										}
										class="px-2.5 py-1.5 text-[12px] font-medium border cursor-pointer"
										style={{
											'border-radius': 'var(--wb-radius)',
											'background-color': selected() ? 'var(--wb-accent-soft)' : 'transparent',
											'border-color': selected() ? 'var(--wb-accent)' : 'var(--wb-border)',
											color: selected() ? 'var(--wb-accent)' : 'var(--wb-ink)',
										}}
									>
										{opt.label}
									</button>
								);
							}}
						</For>
					</div>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<div class="space-y-1.5">
					<label for="wb-education" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Education Level
					</label>
					<select
						id="wb-education"
						value={props.input.educationLevel}
						onChange={(e) =>
							props.onPatchInput({
								educationLevel: e.currentTarget.value as EducationLevel,
							})
						}
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="any">Any</option>
						<option value="elementary">Elementary</option>
						<option value="secondary">Secondary</option>
						<option value="high-school">High school</option>
						<option value="vocational">Vocational</option>
						<option value="university">University</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="wb-employer" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Employer Filter
					</label>
					<input
						id="wb-employer"
						type="text"
						value={props.input.employer}
						onInput={(e) => props.onPatchInput({ employer: e.currentTarget.value })}
						placeholder="Optional company name"
						class="w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="wb-delay" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Polite Delay (ms)
					</label>
					<input
						id="wb-delay"
						type="number"
						min={100}
						max={10000}
						step={100}
						value={props.input.requestDelayMs}
						onInput={(e) =>
							props.onPatchInput({
								requestDelayMs: Math.max(100, Number(e.currentTarget.value) || 100),
							})
						}
						class="w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>
			</div>

			<div class="space-y-1.5">
				<label for="wb-starturls" class="block text-[12px] font-medium" style={LABEL_STYLE}>
					Direct Start URLs (optional — one HTTPS jobs.cz URL per line)
				</label>
				<NewlineListTextarea
					id="wb-starturls"
					values={props.input.startUrls}
					placeholder="https://www.jobs.cz/prace/praha/?q[]=TypeScript"
					onChangeList={(startUrls) => props.onPatchInput({ startUrls })}
				/>
			</div>

			<div
				class="pt-2 border-t grid grid-cols-1 sm:grid-cols-2 gap-3"
				style={{ 'border-color': 'var(--wb-border)' }}
			>
				<label
					class="flex items-center gap-2 text-[13px] cursor-pointer"
					style={{ color: 'var(--wb-ink)' }}
				>
					<input
						type="checkbox"
						checked={props.input.fallbackToAlternateLanguage}
						onChange={(e) =>
							props.onPatchInput({
								fallbackToAlternateLanguage: e.currentTarget.checked,
							})
						}
					/>
					<span>Fallback to alternate CS/EN mutation</span>
				</label>
				<label
					class="flex items-center gap-2 text-[13px] cursor-pointer"
					style={{ color: 'var(--wb-ink)' }}
				>
					<input
						type="checkbox"
						checked={props.input.followExternalAts}
						onChange={(e) => props.onPatchInput({ followExternalAts: e.currentTarget.checked })}
					/>
					<span>Enrich branded microsites &amp; external ATS</span>
				</label>
				<label
					class="flex items-center gap-2 text-[13px] cursor-pointer"
					style={{ color: 'var(--wb-ink)' }}
				>
					<input
						type="checkbox"
						checked={props.input.extractContacts}
						onChange={(e) => props.onPatchInput({ extractContacts: e.currentTarget.checked })}
					/>
					<span>Extract recruiter emails &amp; Czech phones</span>
				</label>
				<label
					class="flex items-center gap-2 text-[13px] cursor-pointer"
					style={{ color: 'var(--wb-ink)' }}
				>
					<input
						type="checkbox"
						checked={props.input.enablePayPerEvent}
						onChange={(e) => props.onPatchInput({ enablePayPerEvent: e.currentTarget.checked })}
					/>
					<span>Emit Pay-Per-Event billing hooks</span>
				</label>
			</div>
		</div>
	);
}

function CompiledTargetsPanel(props: {
	readonly activeActor: TargetActorId;
	readonly compiledPreview: CompiledPreviewState;
	readonly execution: ExecutionState;
	readonly elapsedSeconds: number;
	readonly runMode: 'fixture' | 'live';
	readonly jsonParseError: string | null;
	readonly flat?: boolean;
	readonly onRunExtraction: () => void;
	readonly onOpenDataset: () => void;
}) {
	const isRunning = () => props.execution.status === 'running';
	const hasRecords = () =>
		props.execution.status === 'succeeded' ||
		(props.execution.status === 'running' && props.execution.records.length > 0);
	const isPzr = () => props.activeActor === 'prace-za-rohem';

	return (
		<section
			class={props.flat ? 'p-4 border-b space-y-3' : 'border p-5 space-y-3'}
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
				'border-radius': props.flat ? '0px' : 'var(--wb-radius)',
			}}
		>
			<div class="flex items-center justify-between gap-2">
				<h2
					class="text-[14px] font-semibold"
					style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
				>
					{isPzr() ? 'Live API Query Preview' : 'Compiled Search Targets'}
				</h2>
				<Switch>
					<Match when={props.compiledPreview.actorId === 'jobs-cz' ? props.compiledPreview : null}>
						{(jobsPreview) => (
							<span
								class="text-[11px] font-mono uppercase"
								style={{ color: 'var(--wb-ink-muted)' }}
							>
								Primary: {jobsPreview().primaryLanguage} · Alt: {jobsPreview().alternateLanguage}
							</span>
						)}
					</Match>
					<Match
						when={props.compiledPreview.actorId === 'prace-za-rohem' ? props.compiledPreview : null}
					>
						<span class="text-[11px] font-mono" style={{ color: 'var(--wb-ink-muted)' }}>
							/backend-api/web/search/for_web
						</span>
					</Match>
				</Switch>
			</div>

			<Show
				when={
					props.compiledPreview.actorId === 'prace-za-rohem' &&
					(props.compiledPreview.exceedsPaginationCeiling ||
						(props.compiledPreview.estimatedNumFound !== null &&
							props.compiledPreview.estimatedNumFound > 5050) ||
						Boolean(props.compiledPreview.warning))
						? props.compiledPreview
						: null
				}
			>
				{(pzrPreview) => (
					<div
						role="alert"
						class="p-3 border text-[12px] space-y-1"
						style={{
							'background-color': 'var(--wb-surface-subtle)',
							'border-color': 'var(--wb-warning)',
							color: 'var(--wb-warning)',
							'border-radius': 'var(--wb-radius)',
						}}
						data-test="pzr-ceiling-warning"
					>
						<p class="font-semibold">Pagination Ceiling Warning (numFound &gt; 5,050)</p>
						<p style={{ color: 'var(--wb-ink)' }}>
							{pzrPreview().warning ??
								'Unpartitioned queries cap at 5,050 results (start <= 5000). Enable partitionByRegion to cover all 14 Czech regions.'}
						</p>
					</div>
				)}
			</Show>

			<Show
				when={!props.compiledPreview.error}
				fallback={
					<p class="text-[12px] font-medium" style={{ color: 'var(--wb-danger)' }}>
						{props.compiledPreview.error}
					</p>
				}
			>
				<ul class="space-y-2">
					<For each={props.compiledPreview.urls}>
						{(url) => (
							<li
								class="p-2.5 text-[11px] font-mono break-all border"
								style={{
									'background-color': 'var(--wb-surface-subtle)',
									'border-color': 'var(--wb-border)',
									'border-radius': 'var(--wb-radius)',
									color: 'var(--wb-ink)',
								}}
							>
								{url}
							</li>
						)}
					</For>
				</ul>
			</Show>

			<div class="pt-2 flex flex-wrap items-center gap-2">
				<button
					type="button"
					onClick={() => props.onRunExtraction()}
					disabled={isRunning() || Boolean(props.jsonParseError)}
					class="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold cursor-pointer disabled:opacity-50"
					style={{
						'background-color': 'var(--wb-accent)',
						color: 'var(--wb-accent-ink)',
						'border-radius': 'var(--wb-radius)',
					}}
				>
					<IconPlay class="w-3.5 h-3.5" />
					<span>
						{isRunning()
							? `Scraping... (${props.elapsedSeconds}s)`
							: props.runMode === 'fixture'
								? 'Run Fixture Extraction'
								: isPzr()
									? 'Run Live Práce za Rohem Extraction'
									: 'Run Live Jobs.cz Extraction'}
					</span>
				</button>

				<Show when={hasRecords()}>
					<button
						type="button"
						onClick={() => props.onOpenDataset()}
						class="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium border cursor-pointer"
						style={{
							'border-color': 'var(--wb-border)',
							color: 'var(--wb-ink)',
							'border-radius': 'var(--wb-radius)',
						}}
					>
						<span>Inspect Dataset</span>
						<IconArrowRight class="w-3.5 h-3.5" />
					</button>
				</Show>
			</div>
		</section>
	);
}

function RunTelemetryPanel(props: {
	readonly execution: ExecutionState;
	readonly elapsedSeconds: number;
	readonly horizontal?: boolean;
	readonly flat?: boolean;
}) {
	const metrics = createMemo(() => buildMetricsList(props.execution, props.elapsedSeconds));
	const metricCount = createMemo(() => metrics().length);
	const metricIndices = createMemo(() => Array.from({ length: metricCount() }, (_, idx) => idx));
	const isActive = () =>
		props.execution.status === 'running' || props.execution.status === 'succeeded';

	return (
		<section
			class={props.flat ? 'p-4 space-y-3' : 'border p-5 space-y-3'}
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
				'border-radius': props.flat ? '0px' : 'var(--wb-radius)',
			}}
		>
			<div class="flex items-center justify-between gap-2">
				<h2
					class="text-[14px] font-semibold"
					style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
				>
					Run Status &amp; Telemetry
				</h2>
				<Switch>
					<Match when={props.execution.status === 'running'}>
						<span class="text-[11px] font-mono" style={{ color: 'var(--wb-accent)' }}>
							Fetching / Scraping · {props.elapsedSeconds}s
						</span>
					</Match>
					<Match when={props.execution.status === 'succeeded'}>
						<span class="text-[11px] font-mono" style={{ color: 'var(--wb-success)' }}>
							Done scraping
						</span>
					</Match>
					<Match when={props.execution.status === 'failed'}>
						<span class="text-[11px] font-mono" style={{ color: 'var(--wb-danger)' }}>
							Failed
						</span>
					</Match>
				</Switch>
			</div>

			<div
				class={
					props.horizontal
						? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'
						: 'grid grid-cols-2 sm:grid-cols-3 gap-3'
				}
			>
				<For each={metricIndices()}>
					{(idx) => {
						const metric = () => metrics()[idx];
						return (
							<Show when={metric()}>
								{(m) => (
									<div
										class={props.horizontal ? 'p-2.5 border' : 'p-3 border'}
										style={{
											'background-color': 'var(--wb-surface-subtle)',
											'border-color': 'var(--wb-border)',
											'border-radius': 'var(--wb-radius)',
										}}
									>
										<p class="text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
											{m().label}
										</p>
										<p
											class={`${props.horizontal ? 'text-[16px]' : 'text-[18px]'} font-semibold font-mono tabular-nums mt-0.5`}
											style={{ color: isActive() ? 'var(--wb-ink)' : 'var(--wb-ink-muted)' }}
										>
											{m().value}
										</p>
									</div>
								)}
							</Show>
						);
					}}
				</For>
			</div>

			<div class="min-h-[20px] flex items-center">
				<Switch>
					<Match when={props.execution.status === 'idle'}>
						<p class="text-[12px]" style={{ color: 'var(--wb-ink-muted)' }}>
							Ready to run — execute the fixture dataset or switch to Live Jobs.cz HTTP in the
							background.
						</p>
					</Match>

					<Match when={props.execution.status === 'running' ? props.execution : null}>
						{(running) => (
							<p class="text-[12px] font-mono truncate" style={{ color: 'var(--wb-accent)' }}>
								{running().phase} — running in background, you can freely switch tabs or inspect
								records as they arrive.
							</p>
						)}
					</Match>

					<Match when={props.execution.status === 'failed' ? props.execution : null}>
						{(failed) => (
							<p class="text-[12px] font-medium" style={{ color: 'var(--wb-danger)' }}>
								{failed().message}
							</p>
						)}
					</Match>

					<Match when={props.execution.status === 'succeeded' ? props.execution : null}>
						{(succeeded) => (
							<div
								class="text-[12px] font-mono flex flex-wrap gap-x-4 gap-y-1"
								style={{ color: 'var(--wb-ink-muted)' }}
							>
								<span>JSON-LD: {succeeded().telemetry.templateBreakdown['json-ld']}</span>
								<span>Standard: {succeeded().telemetry.templateBreakdown['jobs-standard']}</span>
								<span>Branded: {succeeded().telemetry.templateBreakdown['branded-microsite']}</span>
								<span>External ATS: {succeeded().telemetry.templateBreakdown['external-ats']}</span>
								<span>
									CS/EN: {succeeded().telemetry.languageBreakdown.cs}/
									{succeeded().telemetry.languageBreakdown.en}
								</span>
							</div>
						)}
					</Match>
				</Switch>
			</div>
		</section>
	);
}

export function WorkbenchView(props: WorkbenchViewProps) {
	return (
		<div class="p-5 lg:p-6 max-w-[1440px] mx-auto space-y-5">
			<WorkbenchHeader
				activeActor={props.state.activeActor}
				runMode={props.state.runMode}
				onSetRunMode={props.onSetRunMode}
				onResetInput={props.onResetInput}
			/>
			<RunTelemetryPanel
				execution={props.state.execution}
				elapsedSeconds={props.elapsedSeconds}
				horizontal
			/>
			<div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
				<div class="xl:col-span-8">
					<InputContractPanel
						state={props.state}
						onPatchInput={props.onPatchInput}
						onPatchPzrInput={props.onPatchPzrInput}
						onSetEditorMode={props.onSetEditorMode}
						onUpdateRawJson={props.onUpdateRawJson}
					/>
				</div>
				<div class="xl:col-span-4 space-y-4">
					<CompiledTargetsPanel
						activeActor={props.state.activeActor}
						compiledPreview={props.state.compiledPreview}
						execution={props.state.execution}
						elapsedSeconds={props.elapsedSeconds}
						runMode={props.state.runMode}
						jsonParseError={props.state.jsonParseError}
						onRunExtraction={props.onRunExtraction}
						onOpenDataset={props.onOpenDataset}
					/>
				</div>
			</div>
		</div>
	);
}
