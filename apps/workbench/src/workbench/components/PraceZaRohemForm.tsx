import { For, createEffect, createSignal, untrack } from 'solid-js';
import type {
	PraceZaRohemActorInput,
	PzrEducationLevel,
	PzrEmploymentType,
	PzrSalaryPeriod,
	PzrSortOrder,
} from '@espoem/prace-za-rohem-actor/contracts';

interface PraceZaRohemFormProps {
	readonly input: PraceZaRohemActorInput;
	readonly spacious?: boolean;
	readonly onPatchInput: (patch: Partial<PraceZaRohemActorInput>) => void;
}

const CZECH_KRAJE: readonly { readonly slug: string; readonly name: string }[] = [
	{ slug: 'hlavni-mesto-praha', name: 'Praha' },
	{ slug: 'stredocesky-kraj', name: 'Středočeský' },
	{ slug: 'jihocesky-kraj', name: 'Jihočeský' },
	{ slug: 'plzensky-kraj', name: 'Plzeňský' },
	{ slug: 'karlovarsky-kraj', name: 'Karlovarský' },
	{ slug: 'ustecky-kraj', name: 'Ústecký' },
	{ slug: 'liberecky-kraj', name: 'Liberecký' },
	{ slug: 'kralovehradecky-kraj', name: 'Královéhradecký' },
	{ slug: 'pardubicky-kraj', name: 'Pardubický' },
	{ slug: 'kraj-vysocina', name: 'Vysočina' },
	{ slug: 'jihomoravsky-kraj', name: 'Jihomoravský' },
	{ slug: 'olomoucky-kraj', name: 'Olomoucký' },
	{ slug: 'zlinsky-kraj', name: 'Zlínský' },
	{ slug: 'moravskoslezsky-kraj', name: 'Moravskoslezský' },
];

const PZR_EMPLOYMENT_OPTIONS: readonly {
	readonly value: PzrEmploymentType;
	readonly label: string;
}[] = [
	{ value: 'full-time', label: 'Full-time (HPP)' },
	{ value: 'part-time', label: 'Part-time' },
	{ value: 'temporary', label: 'Temporary / Brigáda' },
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

function PzrCommaListInput(props: {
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

function PzrNewlineListTextarea(props: {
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
			class="wb-input w-full px-3 py-2 text-[12px] font-mono border"
			style={INPUT_STYLE}
		/>
	);
}

export function PraceZaRohemForm(props: PraceZaRohemFormProps) {
	return (
		<div class={props.spacious ? 'p-6 space-y-6' : 'p-5 space-y-5'}>
			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div class="space-y-1.5">
					<label for="pzr-keywords" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Search Queries (comma-separated)
					</label>
					<PzrCommaListInput
						id="pzr-keywords"
						values={props.input.searchQueries}
						placeholder="skladník, řidič, prodavač"
						onChangeList={(searchQueries) => props.onPatchInput({ searchQueries })}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-locations" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Locations / Addresses (comma-separated)
					</label>
					<PzrCommaListInput
						id="pzr-locations"
						values={props.input.locations}
						placeholder="Praha, Brno, Ostrava"
						onChangeList={(locations) => props.onPatchInput({ locations })}
					/>
				</div>
			</div>

			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<span class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Czech Regions (14 Kraje)
					</span>
					<span class="text-[11px] font-mono" style={LABEL_STYLE}>
						{props.input.partitionByRegion
							? 'All 14 regions active (partitionByRegion)'
							: `${props.input.regions.length} selected`}
					</span>
				</div>
				<div class="flex flex-wrap gap-1.5" role="group" aria-label="Czech regions">
					<For each={CZECH_KRAJE}>
						{(region) => {
							const selected = () =>
								props.input.partitionByRegion || props.input.regions.includes(region.slug);
							return (
								<button
									type="button"
									aria-pressed={selected() ? 'true' : 'false'}
									disabled={props.input.partitionByRegion}
									onClick={() =>
										props.onPatchInput({
											regions: toggleArrayValue(props.input.regions, region.slug),
										})
									}
									class="px-2.5 py-1 text-[12px] font-medium border cursor-pointer disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-1"
									style={{
										'border-radius': 'var(--wb-radius)',
										'background-color': selected() ? 'var(--wb-accent-soft)' : 'transparent',
										'border-color': selected() ? 'var(--wb-accent)' : 'var(--wb-border)',
										color: selected() ? 'var(--wb-accent)' : 'var(--wb-ink)',
										'outline-color': 'var(--wb-accent)',
									}}
								>
									{region.name}
								</button>
							);
						}}
					</For>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-4 gap-4">
				<div class="space-y-1.5">
					<label for="pzr-radius" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Radius (1–100 km)
					</label>
					<input
						id="pzr-radius"
						type="number"
						min={1}
						max={100}
						value={props.input.radiusKm}
						onInput={(e) => {
							const parsed = Number(e.currentTarget.value);
							const clamped = Number.isFinite(parsed) ? Math.min(100, Math.max(1, parsed)) : 20;
							props.onPatchInput({ radiusKm: clamped });
						}}
						class="wb-input w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-sort" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Sort Order
					</label>
					<select
						id="pzr-sort"
						value={props.input.sortBy}
						onChange={(e) => props.onPatchInput({ sortBy: e.currentTarget.value as PzrSortOrder })}
						class="wb-input w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="time">Newest first (time)</option>
						<option value="distance">Nearest first (distance)</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-window" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Published Window
					</label>
					<select
						id="pzr-window"
						value={String(props.input.publishedWithinDays)}
						onChange={(e) =>
							props.onPatchInput({
								publishedWithinDays: Number(e.currentTarget.value) || 0,
							})
						}
						class="wb-input w-full px-3 py-2 text-[13px] border"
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
					<label for="pzr-education" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Education Level
					</label>
					<select
						id="pzr-education"
						value={props.input.educationLevel}
						onChange={(e) =>
							props.onPatchInput({
								educationLevel: e.currentTarget.value as PzrEducationLevel,
							})
						}
						class="wb-input w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="any">Any</option>
						<option value="elementary">Elementary</option>
						<option value="apprenticeship">Apprenticeship (Výuční list)</option>
						<option value="secondary">Secondary (Maturita)</option>
						<option value="university">University</option>
					</select>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-4 gap-4">
				<div class="space-y-1.5">
					<label for="pzr-salary" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Min Salary (CZK)
					</label>
					<input
						id="pzr-salary"
						type="number"
						min={0}
						step={1000}
						value={props.input.salaryMin ?? ''}
						onInput={(e) =>
							props.onPatchInput({
								salaryMin: e.currentTarget.value === '' ? null : Number(e.currentTarget.value),
							})
						}
						placeholder="35000"
						class="wb-input w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-salary-period" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Salary Period
					</label>
					<select
						id="pzr-salary-period"
						value={props.input.salaryPeriod}
						onChange={(e) =>
							props.onPatchInput({
								salaryPeriod: e.currentTarget.value as PzrSalaryPeriod,
							})
						}
						class="wb-input w-full px-3 py-2 text-[13px] border"
						style={INPUT_STYLE}
					>
						<option value="month">Monthly</option>
						<option value="hour">Hourly</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-max" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Max Items
					</label>
					<input
						id="pzr-max"
						type="number"
						min={1}
						max={50000}
						value={props.input.maxItems}
						onInput={(e) =>
							props.onPatchInput({
								maxItems: Math.max(1, Number(e.currentTarget.value) || 1),
							})
						}
						class="wb-input w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>

				<div class="space-y-1.5">
					<label for="pzr-delay" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Polite Delay (ms)
					</label>
					<input
						id="pzr-delay"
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
						class="wb-input w-full px-3 py-2 text-[13px] font-mono tabular-nums border"
						style={INPUT_STYLE}
					/>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<div class="space-y-1.5">
					<span class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Employment Types
					</span>
					<div class="flex flex-wrap gap-2" role="group" aria-label="Employment types">
						<For each={PZR_EMPLOYMENT_OPTIONS}>
							{(opt) => {
								const selected = () => props.input.employmentTypes.includes(opt.value);
								return (
									<button
										type="button"
										aria-pressed={selected() ? 'true' : 'false'}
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

				<div class="space-y-1.5">
					<label for="pzr-exclude" class="block text-[12px] font-medium" style={LABEL_STYLE}>
						Exclude Keywords (comma-separated)
					</label>
					<PzrCommaListInput
						id="pzr-exclude"
						values={props.input.excludeKeywords}
						placeholder="agentura, noční směna"
						onChangeList={(excludeKeywords) => props.onPatchInput({ excludeKeywords })}
					/>
				</div>
			</div>

			<div class="flex items-center gap-4">
				<label
					class="flex items-center gap-2 text-[13px] cursor-pointer"
					style={{ color: 'var(--wb-ink)' }}
				>
					<input
						type="checkbox"
						checked={props.input.onlyDirectEmployers}
						onChange={(e) => props.onPatchInput({ onlyDirectEmployers: e.currentTarget.checked })}
					/>
					<span>Only direct employers (exclude staffing agencies)</span>
				</label>
			</div>

			<div class="space-y-1.5">
				<label for="pzr-starturls" class="block text-[12px] font-medium" style={LABEL_STYLE}>
					Direct Start URLs (optional — one HTTPS pracezarohem.cz URL per line)
				</label>
				<PzrNewlineListTextarea
					id="pzr-starturls"
					values={props.input.startUrls}
					placeholder="https://www.pracezarohem.cz/nabidky/hlavni-mesto-praha"
					onChangeList={(startUrls) => props.onPatchInput({ startUrls })}
				/>
			</div>

			<fieldset
				class="border p-4 space-y-3"
				style={{
					'border-color': 'var(--wb-border)',
					'background-color': 'var(--wb-surface-subtle)',
					'border-radius': 'var(--wb-radius)',
				}}
				data-test="pzr-opt-in-panel"
			>
				<legend
					class="px-1.5 text-[12px] font-semibold uppercase tracking-wider"
					style={{ color: 'var(--wb-ink)' }}
				>
					Opt-In &amp; Enrichments
				</legend>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label
						class="flex items-start gap-2.5 text-[13px] cursor-pointer"
						style={{ color: 'var(--wb-ink)' }}
					>
						<input
							type="checkbox"
							class="mt-0.5"
							checked={props.input.extractContacts}
							onChange={(e) =>
								props.onPatchInput({
									extractContacts: e.currentTarget.checked,
									includeDetails: e.currentTarget.checked ? true : props.input.includeDetails,
								})
							}
						/>
						<span class="space-y-0.5">
							<span class="flex flex-wrap items-center gap-1.5">
								<span>Extract recruiter contacts</span>
								<span
									class="px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase border"
									style={{
										color: 'var(--wb-warning)',
										'border-color': 'var(--wb-warning)',
										'background-color': 'var(--wb-bg)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="badge-gdpr"
								>
									GDPR Opt-In
								</span>
							</span>
							<span class="block text-[11px]" style={LABEL_STYLE}>
								Emits recruiter name, email, and phone from detail API payloads.
							</span>
						</span>
					</label>

					<label
						class="flex items-start gap-2.5 text-[13px] cursor-pointer"
						style={{ color: 'var(--wb-ink)' }}
					>
						<input
							type="checkbox"
							class="mt-0.5"
							checked={props.input.includeCompanyInfo}
							onChange={(e) => props.onPatchInput({ includeCompanyInfo: e.currentTarget.checked })}
						/>
						<span class="space-y-0.5">
							<span class="flex flex-wrap items-center gap-1.5">
								<span>Include ARES company info</span>
								<span
									class="px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase border"
									style={{
										color: 'var(--wb-accent)',
										'border-color': 'var(--wb-accent)',
										'background-color': 'var(--wb-bg)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="badge-ares-ppe"
								>
									ARES · PPE
								</span>
							</span>
							<span class="block text-[11px]" style={LABEL_STYLE}>
								Enriches IČO, legal form, address, and CZ-NACE via Czech ARES registry (billable PPE
								event).
							</span>
						</span>
					</label>

					<label
						class="flex items-start gap-2.5 text-[13px] cursor-pointer"
						style={{ color: 'var(--wb-ink)' }}
					>
						<input
							type="checkbox"
							class="mt-0.5"
							checked={props.input.includeEmployerRating}
							onChange={(e) =>
								props.onPatchInput({ includeEmployerRating: e.currentTarget.checked })
							}
						/>
						<span class="space-y-0.5">
							<span class="flex flex-wrap items-center gap-1.5">
								<span>Include Atmoskop employer rating</span>
								<span
									class="px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase border"
									style={{
										color: 'var(--wb-accent)',
										'border-color': 'var(--wb-accent)',
										'background-color': 'var(--wb-bg)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="badge-atmoskop-ppe"
								>
									Atmoskop · PPE
								</span>
							</span>
							<span class="block text-[11px]" style={LABEL_STYLE}>
								Enriches employer satisfaction &amp; reviews (billable PPE event).
							</span>
						</span>
					</label>

					<label
						class="flex items-start gap-2.5 text-[13px] cursor-pointer"
						style={{ color: 'var(--wb-ink)' }}
					>
						<input
							type="checkbox"
							class="mt-0.5"
							checked={props.input.partitionByRegion}
							onChange={(e) => props.onPatchInput({ partitionByRegion: e.currentTarget.checked })}
						/>
						<span class="space-y-0.5">
							<span class="flex flex-wrap items-center gap-1.5">
								<span>Partition across all 14 Czech regions</span>
								<span
									class="px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase border"
									style={{
										color: 'var(--wb-success)',
										'border-color': 'var(--wb-success)',
										'background-color': 'var(--wb-bg)',
										'border-radius': 'var(--wb-radius)',
									}}
									data-test="badge-partition"
								>
									14 Kraje
								</span>
							</span>
							<span class="block text-[11px]" style={LABEL_STYLE}>
								Bypasses the 5,050 unpartitioned pagination ceiling (start &lt;= 5000).
							</span>
						</span>
					</label>
				</div>

				<div
					class="pt-2 border-t flex flex-wrap gap-4"
					style={{ 'border-color': 'var(--wb-border)' }}
				>
					<label
						class="flex items-center gap-2 text-[12px] cursor-pointer"
						style={{ color: 'var(--wb-ink-muted)' }}
					>
						<input
							type="checkbox"
							checked={props.input.includeDetails}
							disabled={props.input.extractContacts}
							onChange={(e) => props.onPatchInput({ includeDetails: e.currentTarget.checked })}
						/>
						<span>Fetch advert detail JSON payloads</span>
					</label>

					<label
						class="flex items-center gap-2 text-[12px] cursor-pointer"
						style={{ color: 'var(--wb-ink-muted)' }}
					>
						<input
							type="checkbox"
							checked={props.input.enablePayPerEvent}
							onChange={(e) => props.onPatchInput({ enablePayPerEvent: e.currentTarget.checked })}
						/>
						<span>Emit Pay-Per-Event billing hooks</span>
					</label>
				</div>
			</fieldset>
		</div>
	);
}
