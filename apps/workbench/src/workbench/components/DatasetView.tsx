import {
	type SortingState,
	createColumnHelper,
	createSortedRowModel,
	rowSortingFeature,
	sortFn_alphanumeric,
	sortFn_basic,
	tableFeatures,
} from '@tanstack/table-core';
import { For, Show, createMemo } from 'solid-js';
import type {
	NormalizedJobRecord,
	ResolvedLanguage,
	SourceTemplate,
	WorkMode,
} from '@espoem/jobs-cz-actor/contracts';
import { recordsToCsv } from '@espoem/jobs-cz-actor/security';
import { createSolid2Reactivity, createSolid2Table } from '../solidTable.ts';
import {
	type DatasetFilters,
	type DatasetSortBy,
	type InspectorState,
	effectiveUpdatedAt,
	formatSalaryPeriodSuffix,
	normalizedMonthlySalary,
	sortByToTableSorting,
	tableSortingToSortBy,
} from '../state.ts';
import {
	IconArrowUpDown,
	IconDownload,
	IconExternalLink,
	IconSearch,
	IconTrash,
	IconX,
} from './Icons.tsx';

interface DatasetViewProps {
	readonly records: readonly NormalizedJobRecord[];
	readonly totalCount: number;
	readonly filters: DatasetFilters;
	readonly inspector: InspectorState;
	readonly inspectedRecord: NormalizedJobRecord | null;
	readonly onPatchFilters: (patch: Partial<DatasetFilters>) => void;
	readonly onClearDataset: () => void;
	readonly onOpenInspector: (jobId: string) => void;
	readonly onSetInspectorTab: (tab: 'overview' | 'contacts' | 'json') => void;
	readonly onCloseInspector: () => void;
	readonly onGoToWorkbench: () => void;
}

function formatNumber(n: number): string {
	return n.toLocaleString('en-US');
}

function formatSalary(record: NormalizedJobRecord): string {
	if (record.salaryMin === null && record.salaryMax === null) return 'Undisclosed';
	const curr = record.salaryCurrency ?? 'CZK';
	const suffix = formatSalaryPeriodSuffix(record.salaryPeriod);
	if (record.salaryMin !== null && record.salaryMax !== null) {
		return `${formatNumber(record.salaryMin)}–${formatNumber(record.salaryMax)} ${curr}${suffix}`;
	}
	return `${formatNumber(record.salaryMin ?? record.salaryMax ?? 0)} ${curr}${suffix}`;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	URL.revokeObjectURL(url);
}

function createDatasetFeatures() {
	return tableFeatures({
		coreReactivityFeature: createSolid2Reactivity(),
		rowSortingFeature,
		sortedRowModel: createSortedRowModel(),
		sortFns: {
			alphanumeric: sortFn_alphanumeric,
			basic: sortFn_basic,
		},
	});
}

type DatasetTableFeatures = ReturnType<typeof createDatasetFeatures>;

const columnHelper = createColumnHelper<DatasetTableFeatures, NormalizedJobRecord>();

const DATASET_COLUMNS = columnHelper.columns([
	columnHelper.accessor('title', {
		id: 'title',
		header: 'Role & Company',
		sortFn: 'alphanumeric',
	}),
	columnHelper.accessor('location', {
		id: 'location',
		header: 'Location & Mode',
		sortFn: 'alphanumeric',
	}),
	columnHelper.accessor((row) => normalizedMonthlySalary(row), {
		id: 'salary',
		header: 'Salary',
		sortFn: 'basic',
	}),
	columnHelper.accessor('languageMutation', {
		id: 'language',
		header: 'Lang / Template',
		sortFn: 'alphanumeric',
	}),
	columnHelper.accessor((row) => row.contactEmails.length + row.contactPhones.length, {
		id: 'contacts',
		header: 'Contacts',
		sortFn: 'basic',
	}),
	columnHelper.accessor((row) => Date.parse(effectiveUpdatedAt(row) ?? '') || 0, {
		id: 'updatedAt',
		header: 'Updated',
		sortFn: 'basic',
	}),
]);

const DATASET_SORT_OPTIONS: readonly { readonly value: DatasetSortBy; readonly label: string }[] = [
	{ value: 'salaryDesc', label: 'Sort: Salary (High)' },
	{ value: 'salaryAsc', label: 'Sort: Salary (Low)' },
	{ value: 'activityDesc', label: 'Sort: Updated (New)' },
	{ value: 'activityAsc', label: 'Sort: Updated (Old)' },
	{ value: 'publishedDesc', label: 'Sort: Published (New)' },
	{ value: 'publishedAsc', label: 'Sort: Published (Old)' },
	{ value: 'titleAsc', label: 'Sort: Title (A–Z)' },
	{ value: 'titleDesc', label: 'Sort: Title (Z–A)' },
	{ value: 'locationAsc', label: 'Sort: Location (A–Z)' },
	{ value: 'locationDesc', label: 'Sort: Location (Z–A)' },
	{ value: 'languageAsc', label: 'Sort: Lang (CS–EN)' },
	{ value: 'languageDesc', label: 'Sort: Lang (EN–CS)' },
	{ value: 'contactsDesc', label: 'Sort: Contacts (Most)' },
	{ value: 'contactsAsc', label: 'Sort: Contacts (Least)' },
];

export function DatasetView(props: DatasetViewProps) {
	const sorting = createMemo<SortingState>(() => sortByToTableSorting(props.filters.sortBy));
	const features = createDatasetFeatures();

	const table = createSolid2Table<DatasetTableFeatures, NormalizedJobRecord>(
		() => props.records,
		() => ({ sorting: sorting() }),
		{
			features,
			columns: DATASET_COLUMNS,
			manualSorting: true,
			enableSortingRemoval: false,
			getRowId: (row) => row.jobId,
			onSortingChange: (updater) => {
				const next = typeof updater === 'function' ? updater(sorting()) : updater;
				props.onPatchFilters({ sortBy: tableSortingToSortBy(next) });
			},
		},
	);

	const rowIds = createMemo(() => table.getRowModel().rows.map((r) => r.original.jobId));
	const recordById = createMemo(
		() => new Map(table.getRowModel().rows.map((r) => [r.original.jobId, r.original])),
	);

	const cellPadding = 'py-2.5 px-3.5';

	const inputStyle = {
		'background-color': 'var(--wb-surface)',
		'border-color': 'var(--wb-border)',
		color: 'var(--wb-ink)',
		'border-radius': 'var(--wb-radius)',
	};

	const handleExportCsv = () => {
		const rows = table.getRowModel().rows.map((r) => r.original);
		const csv = recordsToCsv(rows);
		triggerDownload('jobs-cz-dataset.csv', csv, 'text/csv;charset=utf-8');
	};

	const handleExportJson = () => {
		const rows = table.getRowModel().rows.map((r) => r.original);
		triggerDownload(
			'jobs-cz-dataset.json',
			JSON.stringify(rows, null, '\t'),
			'application/json;charset=utf-8',
		);
	};

	const handleToggleSort = (columnId: string) => {
		const current = sorting()[0];
		const next: SortingState =
			current && current.id === columnId
				? [{ id: columnId, desc: !current.desc }]
				: [
						{
							id: columnId,
							desc: columnId === 'salary' || columnId === 'updatedAt' || columnId === 'contacts',
						},
					];
		props.onPatchFilters({ sortBy: tableSortingToSortBy(next) });
	};

	const sortIndicator = (columnId: string): string => {
		const current = sorting()[0];
		if (!current || current.id !== columnId) return '';
		return current.desc ? '↓' : '↑';
	};

	return (
		<div class="p-5 lg:p-6 max-w-[1440px] mx-auto space-y-4 relative">
			<div class="flex flex-wrap items-end justify-between gap-4">
				<div class="space-y-1">
					<h1
						class="text-3xl font-bold tracking-wide uppercase"
						style={{
							'font-family': 'var(--wb-font-display)',
							'letter-spacing': '0.01em',
							color: 'var(--wb-ink)',
						}}
					>
						Normalized Dataset Explorer
					</h1>
					<p class="text-[14px]" style={{ color: 'var(--wb-ink-muted)' }}>
						Showing{' '}
						<strong class="font-mono tabular-nums" style={{ color: 'var(--wb-ink)' }}>
							{table.getRowModel().rows.length}
						</strong>{' '}
						of{' '}
						<strong class="font-mono tabular-nums" style={{ color: 'var(--wb-ink)' }}>
							{props.totalCount}
						</strong>{' '}
						normalized Jobs.cz records · Powered by TanStack Table v9. Click any header to sort or
						select a record to inspect details.
					</p>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={handleExportCsv}
						disabled={props.records.length === 0}
						class="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border cursor-pointer disabled:opacity-40"
						style={inputStyle}
					>
						<IconDownload class="w-3.5 h-3.5" />
						<span>Export CSV (Formula-Safe)</span>
					</button>
					<button
						type="button"
						onClick={handleExportJson}
						disabled={props.records.length === 0}
						class="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border cursor-pointer disabled:opacity-40"
						style={inputStyle}
					>
						<IconDownload class="w-3.5 h-3.5" />
						<span>Export JSON</span>
					</button>
					<Show when={props.totalCount > 0}>
						<button
							type="button"
							onClick={() => props.onClearDataset()}
							class="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium border cursor-pointer"
							style={{
								...inputStyle,
								color: 'var(--wb-danger)',
							}}
						>
							<IconTrash class="w-3.5 h-3.5" />
							<span>Clear</span>
						</button>
					</Show>
				</div>
			</div>

			<section
				class="p-4 border grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 gap-3"
				style={{
					'background-color': 'var(--wb-surface)',
					'border-color': 'var(--wb-border)',
					'border-radius': 'var(--wb-radius)',
				}}
			>
				<div class="lg:col-span-2 relative">
					<span
						class="absolute left-3 top-2.5 pointer-events-none"
						style={{ color: 'var(--wb-ink-muted)' }}
					>
						<IconSearch class="w-4 h-4" />
					</span>
					<input
						type="text"
						value={props.filters.search}
						onInput={(e) => props.onPatchFilters({ search: e.currentTarget.value })}
						placeholder="Filter title, company, city, benefit..."
						class="wb-input w-full pl-9 pr-3 py-1.5 text-[13px]"
						style={inputStyle}
						aria-label="Search dataset"
					/>
				</div>

				<select
					value={props.filters.workMode}
					onChange={(e) =>
						props.onPatchFilters({ workMode: e.currentTarget.value as 'all' | WorkMode })
					}
					class="px-2.5 py-1.5 text-[13px] border"
					style={inputStyle}
					aria-label="Filter by work mode"
				>
					<option value="all">All work modes</option>
					<option value="remote">Remote</option>
					<option value="hybrid">Hybrid</option>
					<option value="on-site">On-site</option>
				</select>

				<select
					value={props.filters.language}
					onChange={(e) =>
						props.onPatchFilters({ language: e.currentTarget.value as 'all' | ResolvedLanguage })
					}
					class="px-2.5 py-1.5 text-[13px] border"
					style={inputStyle}
					aria-label="Filter by language"
				>
					<option value="all">CS + EN mutations</option>
					<option value="cs">Czech (CS)</option>
					<option value="en">English (EN)</option>
				</select>

				<select
					value={props.filters.template}
					onChange={(e) =>
						props.onPatchFilters({ template: e.currentTarget.value as 'all' | SourceTemplate })
					}
					class="px-2.5 py-1.5 text-[13px] border"
					style={inputStyle}
					aria-label="Filter by parser template"
				>
					<option value="all">All templates</option>
					<option value="json-ld">JSON-LD</option>
					<option value="jobs-standard">Jobs.cz Standard</option>
					<option value="branded-microsite">Branded Microsite</option>
					<option value="external-ats">External ATS</option>
				</select>

				<select
					value={props.filters.sortBy}
					onChange={(e) => props.onPatchFilters({ sortBy: e.currentTarget.value as DatasetSortBy })}
					class="px-2.5 py-1.5 text-[13px] border"
					style={inputStyle}
					aria-label="Sort dataset"
				>
					<For each={DATASET_SORT_OPTIONS}>
						{(opt) => <option value={opt.value}>{opt.label}</option>}
					</For>
				</select>

				<label
					class="flex items-center gap-2 px-2.5 py-1.5 text-[12px] border cursor-pointer select-none"
					style={inputStyle}
				>
					<input
						type="checkbox"
						checked={props.filters.contactsOnly}
						onChange={(e) => props.onPatchFilters({ contactsOnly: e.currentTarget.checked })}
					/>
					<span>With contacts</span>
				</label>
			</section>

			<Show
				when={props.totalCount > 0}
				fallback={
					<div
						class="p-10 border text-center space-y-3"
						style={{
							'background-color': 'var(--wb-surface)',
							'border-color': 'var(--wb-border)',
							'border-radius': 'var(--wb-radius)',
						}}
					>
						<p class="text-[15px] font-semibold" style={{ color: 'var(--wb-ink)' }}>
							No extracted records yet
						</p>
						<p class="text-[13px] max-w-md mx-auto" style={{ color: 'var(--wb-ink-muted)' }}>
							Run a Fixture or Live Jobs.cz extraction from the Workbench to populate the normalized
							dataset and inspect individual records.
						</p>
						<button
							type="button"
							onClick={() => props.onGoToWorkbench()}
							class="px-4 py-2 text-[13px] font-semibold cursor-pointer"
							style={{
								'background-color': 'var(--wb-accent)',
								color: 'var(--wb-accent-ink)',
								'border-radius': 'var(--wb-radius)',
							}}
						>
							Open Actor Workbench
						</button>
					</div>
				}
			>
				<div
					class="border overflow-x-auto"
					style={{
						'background-color': 'var(--wb-surface)',
						'border-color': 'var(--wb-border)',
						'border-radius': 'var(--wb-radius)',
					}}
				>
					<table class="w-full text-left border-collapse">
						<thead>
							<tr
								class="border-b text-[11px] uppercase tracking-wider font-semibold"
								style={{
									'border-color': 'var(--wb-border)',
									'background-color': 'var(--wb-surface-subtle)',
									color: 'var(--wb-ink-muted)',
								}}
							>
								<For each={table.getHeaderGroups()[0]?.headers ?? []}>
									{(header) => (
										<th class={cellPadding}>
											<button
												type="button"
												onClick={() => handleToggleSort(header.id)}
												class="inline-flex items-center gap-1.5 uppercase tracking-wider font-semibold cursor-pointer hover:underline"
												style={{ color: 'var(--wb-ink-muted)' }}
											>
												<span>{String(header.column.columnDef.header ?? header.id)}</span>
												<Show
													when={sortIndicator(header.id)}
													fallback={<IconArrowUpDown class="w-3 h-3 opacity-60" />}
												>
													{(dir) => (
														<span class="font-mono" style={{ color: 'var(--wb-accent)' }}>
															{dir()}
														</span>
													)}
												</Show>
											</button>
										</th>
									)}
								</For>
							</tr>
						</thead>
						<tbody class="divide-y" style={{ 'border-color': 'var(--wb-border)' }}>
							<For each={rowIds()}>
								{(jobId) => {
									const record = () => recordById().get(jobId);
									const selected = () =>
										props.inspector.status === 'open' && props.inspector.jobId === jobId;
									return (
										<Show when={record()}>
											{(rec) => (
												<tr
													tabindex={0}
													onClick={() => props.onOpenInspector(jobId)}
													onKeyDown={(e) => {
														if (e.key === 'Enter' || e.key === ' ') {
															e.preventDefault();
															props.onOpenInspector(jobId);
														}
													}}
													class="cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--wb-accent)] focus-visible:-outline-offset-2"
													style={{
														'background-color': selected()
															? 'var(--wb-accent-soft)'
															: 'transparent',
														'border-color': 'var(--wb-border)',
													}}
												>
													<td class={`${cellPadding} max-w-[320px]`}>
														<p
															class="text-[12px] font-mono font-semibold truncate"
															style={{ color: 'var(--wb-ink)' }}
														>
															{rec().title}
														</p>
														<p
															class="text-[12px] truncate"
															style={{ color: 'var(--wb-ink-muted)' }}
														>
															{rec().company} · <span class="font-mono">#{rec().jobId}</span>
														</p>
													</td>
													<td
														class={`${cellPadding} text-[13px]`}
														style={{ color: 'var(--wb-ink)' }}
													>
														<div>{rec().location}</div>
														<div
															class="text-[11px] uppercase font-mono"
															style={{ color: 'var(--wb-ink-muted)' }}
														>
															{rec().workMode}
															{rec().employmentTypes.length > 0
																? ` · ${rec().employmentTypes.join(', ')}`
																: ''}
														</div>
													</td>
													<td
														class={`${cellPadding} text-[13px] font-mono tabular-nums whitespace-nowrap`}
														style={{ color: 'var(--wb-ink)' }}
													>
														{formatSalary(rec())}
													</td>
													<td class={`${cellPadding} text-[12px] font-mono`}>
														<div style={{ color: 'var(--wb-ink)' }}>
															{rec().languageMutation.toUpperCase()}
															{rec().isExternalAts ? ' · ATS' : ''}
														</div>
														<div style={{ color: 'var(--wb-ink-muted)' }}>
															{rec().sourceTemplate}
														</div>
													</td>
													<td class={`${cellPadding} text-[12px] font-mono tabular-nums`}>
														<Show
															when={
																rec().contactEmails.length > 0 || rec().contactPhones.length > 0
															}
															fallback={<span style={{ color: 'var(--wb-ink-muted)' }}>—</span>}
														>
															<span style={{ color: 'var(--wb-success)' }}>
																{rec().contactEmails.length} email · {rec().contactPhones.length}{' '}
																phone
															</span>
														</Show>
													</td>
													<td
														class={`${cellPadding} text-[12px] font-mono tabular-nums whitespace-nowrap`}
														style={{ color: 'var(--wb-ink-muted)' }}
													>
														<div
															style={{
																color: rec().updatedAt ? 'var(--wb-ink)' : 'var(--wb-ink-muted)',
															}}
														>
															{effectiveUpdatedAt(rec())?.slice(0, 10) ?? '—'}
														</div>
														<Show
															when={
																rec().updatedAt &&
																rec().publishedAt &&
																rec().updatedAt?.slice(0, 10) !== rec().publishedAt?.slice(0, 10)
																	? rec().publishedAt
																	: null
															}
														>
															{(pub) => (
																<div class="text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
																	Published {pub().slice(0, 10)}
																</div>
															)}
														</Show>
														<Show when={!rec().updatedAt && !rec().publishedAt && rec().scrapedAt}>
															<div class="text-[11px]" style={{ color: 'var(--wb-ink-muted)' }}>
																Scraped
															</div>
														</Show>
													</td>
												</tr>
											)}
										</Show>
									);
								}}
							</For>
						</tbody>
					</table>
				</div>
			</Show>

			<Show
				when={
					props.inspector.status === 'open' && props.inspectedRecord ? props.inspectedRecord : null
				}
			>
				{(rec) => (
					<>
						<div
							class="fixed inset-0 bg-black/20 z-30"
							onClick={() => props.onCloseInspector()}
							aria-hidden="true"
						/>
						<div
							class="fixed inset-y-0 right-0 w-full max-w-[520px] border-l z-40 flex flex-col"
							style={{
								'background-color': 'var(--wb-surface)',
								'border-color': 'var(--wb-border)',
							}}
							role="dialog"
							aria-modal="true"
							aria-label="Job record inspector"
						>
							<div
								class="p-5 border-b flex items-start justify-between gap-3"
								style={{ 'border-color': 'var(--wb-border)' }}
							>
								<div class="min-w-0">
									<p
										class="text-[11px] font-mono uppercase"
										style={{ color: 'var(--wb-ink-muted)' }}
									>
										Job #{rec().jobId} · {rec().languageMutation.toUpperCase()} ·{' '}
										{rec().sourceTemplate}
									</p>
									<h2
										class="text-[17px] font-semibold mt-0.5"
										style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
									>
										{rec().title}
									</h2>
									<p class="text-[13px]" style={{ color: 'var(--wb-ink-muted)' }}>
										{rec().company} — {rec().location}
									</p>
								</div>
								<button
									type="button"
									onClick={() => props.onCloseInspector()}
									class="p-1.5 border cursor-pointer"
									style={{
										'border-color': 'var(--wb-border)',
										'border-radius': 'var(--wb-radius)',
									}}
									aria-label="Close inspector"
								>
									<IconX class="w-4 h-4" />
								</button>
							</div>

							<div
								class="px-5 py-2.5 border-b flex items-center gap-2"
								style={{
									'border-color': 'var(--wb-border)',
									'background-color': 'var(--wb-surface-subtle)',
								}}
							>
								<For each={['overview', 'contacts', 'json'] as const}>
									{(tab) => {
										const isTabActive = () =>
											props.inspector.status === 'open' && props.inspector.tab === tab;
										return (
											<button
												type="button"
												onClick={() => props.onSetInspectorTab(tab)}
												class="px-2.5 py-1 text-[12px] font-medium cursor-pointer border"
												style={{
													'border-radius': 'var(--wb-radius)',
													'background-color': isTabActive() ? 'var(--wb-surface)' : 'transparent',
													'border-color': isTabActive() ? 'var(--wb-accent)' : 'transparent',
													color: isTabActive() ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
												}}
											>
												{tab === 'overview'
													? 'Overview'
													: tab === 'contacts'
														? 'Recruiter Contacts'
														: 'Normalized JSON'}
											</button>
										);
									}}
								</For>
							</div>

							<div class="p-5 overflow-y-auto flex-1 space-y-4">
								<Show
									when={props.inspector.status === 'open' && props.inspector.tab === 'overview'}
								>
									<div class="grid grid-cols-2 gap-3 text-[12px]">
										<div
											class="p-3 border"
											style={{
												'border-color': 'var(--wb-border)',
												'border-radius': 'var(--wb-radius)',
											}}
										>
											<p style={{ color: 'var(--wb-ink-muted)' }}>Compensation</p>
											<p
												class="font-mono font-semibold tabular-nums mt-0.5"
												style={{ color: 'var(--wb-ink)' }}
											>
												{formatSalary(rec())}
											</p>
										</div>
										<div
											class="p-3 border"
											style={{
												'border-color': 'var(--wb-border)',
												'border-radius': 'var(--wb-radius)',
											}}
										>
											<p style={{ color: 'var(--wb-ink-muted)' }}>Work Mode / Contract</p>
											<p class="font-mono font-semibold mt-0.5" style={{ color: 'var(--wb-ink)' }}>
												{rec().workMode}
												{rec().employmentTypes.length > 0
													? ` · ${rec().employmentTypes.join(', ')}`
													: ''}
											</p>
										</div>
										<div
											class="p-3 border"
											style={{
												'border-color': 'var(--wb-border)',
												'border-radius': 'var(--wb-radius)',
											}}
										>
											<p style={{ color: 'var(--wb-ink-muted)' }}>Published</p>
											<p
												class="font-mono font-semibold tabular-nums mt-0.5"
												style={{ color: 'var(--wb-ink)' }}
											>
												{rec().publishedAt?.slice(0, 10) ?? '—'}
											</p>
										</div>
										<div
											class="p-3 border"
											style={{
												'border-color': 'var(--wb-border)',
												'border-radius': 'var(--wb-radius)',
											}}
										>
											<p style={{ color: 'var(--wb-ink-muted)' }}>Last Updated</p>
											<p
												class="font-mono font-semibold tabular-nums mt-0.5"
												style={{
													color: rec().updatedAt ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
												}}
											>
												{rec().updatedAt?.slice(0, 10) ?? '—'}
											</p>
										</div>
									</div>

									<div class="space-y-1.5">
										<h3
											class="text-[12px] font-semibold uppercase tracking-wider"
											style={{ color: 'var(--wb-ink-muted)' }}
										>
											Description
										</h3>
										<p
											class="text-[13px] leading-[1.65] whitespace-pre-line break-words"
											style={{ color: 'var(--wb-ink)' }}
										>
											{rec().descriptionText}
										</p>
									</div>

									<Show when={rec().benefits.length > 0}>
										<div class="space-y-1.5">
											<h3
												class="text-[12px] font-semibold uppercase tracking-wider"
												style={{ color: 'var(--wb-ink-muted)' }}
											>
												Benefits
											</h3>
											<ul
												class="list-disc pl-5 text-[13px] space-y-1"
												style={{ color: 'var(--wb-ink)' }}
											>
												<For each={rec().benefits}>{(b) => <li>{b}</li>}</For>
											</ul>
										</div>
									</Show>

									<Show when={rec().requiredLanguages.length > 0}>
										<div class="space-y-1.5">
											<h3
												class="text-[12px] font-semibold uppercase tracking-wider"
												style={{ color: 'var(--wb-ink-muted)' }}
											>
												Required Languages
											</h3>
											<ul
												class="list-disc pl-5 text-[13px] space-y-1"
												style={{ color: 'var(--wb-ink)' }}
											>
												<For each={rec().requiredLanguages}>{(lang) => <li>{lang}</li>}</For>
											</ul>
										</div>
									</Show>

									<a
										href={rec().canonicalUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="inline-flex items-center gap-1.5 text-[12px] font-medium hover:underline"
										style={{ color: 'var(--wb-accent)' }}
									>
										<span>Canonical listing URL</span>
										<IconExternalLink class="w-3.5 h-3.5" />
									</a>
								</Show>

								<Show
									when={props.inspector.status === 'open' && props.inspector.tab === 'contacts'}
								>
									<div class="space-y-4 text-[13px]">
										<div>
											<p class="text-[12px] font-semibold" style={{ color: 'var(--wb-ink-muted)' }}>
												Contact Person
											</p>
											<p class="mt-0.5" style={{ color: 'var(--wb-ink)' }}>
												{rec().contactName ?? 'Not listed'}
											</p>
										</div>
										<div>
											<p class="text-[12px] font-semibold" style={{ color: 'var(--wb-ink-muted)' }}>
												Emails
											</p>
											<Show
												when={rec().contactEmails.length > 0}
												fallback={
													<p class="mt-0.5" style={{ color: 'var(--wb-ink-muted)' }}>
														None extracted
													</p>
												}
											>
												<ul class="mt-1 space-y-1 font-mono text-[12px]">
													<For each={rec().contactEmails}>
														{(email) => <li style={{ color: 'var(--wb-ink)' }}>{email}</li>}
													</For>
												</ul>
											</Show>
										</div>
										<div>
											<p class="text-[12px] font-semibold" style={{ color: 'var(--wb-ink-muted)' }}>
												Phone Numbers
											</p>
											<Show
												when={rec().contactPhones.length > 0}
												fallback={
													<p class="mt-0.5" style={{ color: 'var(--wb-ink-muted)' }}>
														None extracted
													</p>
												}
											>
												<ul class="mt-1 space-y-1 font-mono text-[12px]">
													<For each={rec().contactPhones}>
														{(phone) => <li style={{ color: 'var(--wb-ink)' }}>{phone}</li>}
													</For>
												</ul>
											</Show>
										</div>
									</div>
								</Show>

								<Show when={props.inspector.status === 'open' && props.inspector.tab === 'json'}>
									<pre
										class="p-3 text-[11px] font-mono overflow-x-auto border leading-relaxed"
										style={{
											'background-color': 'var(--wb-surface-subtle)',
											'border-color': 'var(--wb-border)',
											'border-radius': 'var(--wb-radius)',
											color: 'var(--wb-ink)',
										}}
									>
										{JSON.stringify(rec(), null, '\t')}
									</pre>
								</Show>
							</div>
						</div>
					</>
				)}
			</Show>
		</div>
	);
}
