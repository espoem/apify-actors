import { useQuery } from '@tanstack/solid-query';
import { Errored, For, Loading, Show, createSignal } from 'solid-js';

interface ModuleDoc {
	readonly name: string;
	readonly file: string;
	readonly effectService: string;
	readonly responsibilities: string;
	readonly publicSignature: string;
}

interface SchemasPayload {
	readonly actor: unknown;
	readonly input: unknown;
	readonly dataset: unknown;
}

const DEEP_MODULES: readonly ModuleDoc[] = [
	{
		name: 'Contracts & Effect Schemas',
		file: 'src/scraper/contracts.ts',
		effectService: 'Schema.decodeUnknownEffect(JobsCzActorInputSchema)',
		responsibilities:
			'Defines the single source of truth for JobsCzActorInput, NormalizedJobRecord, RunTelemetrySummary, and bilingual mutation types.',
		publicSignature:
			'decodeActorInput(raw: unknown): Effect<JobsCzActorInput, InputValidationError>',
	},
	{
		name: 'Search URL Compiler (CS + EN)',
		file: 'src/scraper/urlCompiler.ts',
		effectService: 'Pure Effect module',
		responsibilities:
			'Compiles startUrls or faceted search inputs into Czech (/prace/...) and English (/en/jobs/...) URLs with SSRF guard checks.',
		publicSignature:
			'compileSearchUrls(input: JobsCzActorInput): Effect<CompiledSearchPlan, UrlCompilationError | SecurityViolationError>',
	},
	{
		name: 'Bilingual 4-Tier Extractor',
		file: 'src/scraper/extractors.ts',
		effectService: 'Pure Cheerio + Effect pipeline',
		responsibilities:
			'Extracts job details from JSON-LD JobPosting, standard Jobs.cz HTML, branded microsites, and external ATS targets with language-mutation fallback.',
		publicSignature:
			'extractJobDetail(html, url, lang, options): Effect<ExtractionOutcome, ParseFailureError>',
	},
	{
		name: 'Friendly Rate Limiter & Security Guard',
		file: 'src/scraper/rateLimiter.ts · src/scraper/security.ts',
		effectService: 'RateLimiterService (Context.Service)',
		responsibilities:
			'Enforces per-host polite delays with jitter, Retry-After backoff, HTTPS-only SSRF blocking, ReDoS bounds, and formula-safe CSV escaping.',
		publicSignature:
			'assertSafeOutboundUrl(rawUrl, allowExternalAts): Effect<URL, SecurityViolationError>',
	},
	{
		name: 'Guardrails & Pay-Per-Event Service',
		file: 'src/scraper/guardrails.ts',
		effectService: 'DeduplicationService · BillingService',
		responsibilities:
			'Coordinates per-run and cross-run KVS jobId deduplication, incremental publishedWithinDays cutoffs, and Apify Pay-Per-Event hooks.',
		publicSignature: 'shouldAcceptRecord(jobId, publishedAt, cutoffDays): Effect<DedupeDecision>',
	},
	{
		name: 'Scraper Orchestrator & Apify v4 Adapter',
		file: 'src/scraper/orchestrator.ts · src/scraper/apifyAdapter.ts',
		effectService: 'HttpFetcherService + Crawlee v4 CheerioCrawler',
		responsibilities:
			'Runs the end-to-end Effect program across fixture or live HTTP/Crawlee transports, emitting normalized records and structured telemetry.',
		publicSignature:
			'runJobsCzScraper(rawInput): Effect<ScraperRunResult, ScraperError, ScraperRuntimeEnv>',
	},
];

async function fetchSchemas(): Promise<SchemasPayload> {
	const res = await fetch('/api/schemas');
	if (!res.ok) {
		throw new Error(`Failed to load Apify schemas (${res.status})`);
	}
	return (await res.json()) as SchemasPayload;
}

function SchemasInspector() {
	const [activeTab, setActiveTab] = createSignal<'input' | 'dataset' | 'actor'>('input');

	const schemasQuery = useQuery(() => ({
		queryKey: ['apify-schemas'],
		queryFn: fetchSchemas,
		staleTime: 60_000,
	}));

	const formattedSchema = () => {
		const data = schemasQuery.data;
		if (!data) return '';
		if (activeTab() === 'input') return JSON.stringify(data.input, null, '\t');
		if (activeTab() === 'dataset') return JSON.stringify(data.dataset, null, '\t');
		return JSON.stringify(data.actor, null, '\t');
	};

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
				class="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2"
				style={{
					'border-color': 'var(--wb-border)',
					'background-color': 'var(--wb-surface-subtle)',
				}}
			>
				<h2 class="text-[14px] font-semibold" style={{ color: 'var(--wb-ink)' }}>
					Apify v4 Specification Files (.actor/)
				</h2>
				<div class="flex items-center gap-1">
					<For
						each={
							[
								{ id: 'input', label: 'input_schema.json' },
								{ id: 'dataset', label: 'dataset_schema.json' },
								{ id: 'actor', label: 'actor.json' },
							] as const
						}
					>
						{(tab) => (
							<button
								type="button"
								onClick={() => setActiveTab(tab.id)}
								class="px-2.5 py-1 text-[12px] font-mono cursor-pointer border"
								style={{
									'border-radius': '4px',
									'background-color':
										activeTab() === tab.id ? 'var(--wb-accent-soft)' : 'transparent',
									'border-color': activeTab() === tab.id ? 'var(--wb-accent)' : 'var(--wb-border)',
									color: activeTab() === tab.id ? 'var(--wb-accent)' : 'var(--wb-ink-muted)',
								}}
							>
								{tab.label}
							</button>
						)}
					</For>
				</div>
			</div>
			<pre
				class="p-5 text-[12px] font-mono overflow-x-auto max-h-[420px] leading-relaxed"
				style={{ color: 'var(--wb-ink)' }}
			>
				<Show when={formattedSchema()} fallback="Loading Apify schema contracts...">
					{formattedSchema()}
				</Show>
			</pre>
		</section>
	);
}

export function ApiModulesView() {
	return (
		<div class="p-6 lg:p-8 max-w-[1360px] mx-auto space-y-8">
			<div class="space-y-1">
				<h1
					class="text-2xl font-semibold tracking-tight"
					style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
				>
					Deep Modules &amp; Public Library API
				</h1>
				<p class="text-[14px] max-w-3xl" style={{ color: 'var(--wb-ink-muted)' }}>
					Six cohesive TypeScript modules built on Effect v4 services, typed errors, and explicit
					contracts. Import directly from <code class="font-mono">src/scraper/index.ts</code> or run
					as an Apify v4 Actor. Schemas below are cached via TanStack Solid Query v6.
				</p>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
				<For each={DEEP_MODULES}>
					{(mod) => (
						<article
							class="p-5 border space-y-2.5"
							style={{
								'background-color': 'var(--wb-surface)',
								'border-color': 'var(--wb-border)',
								'border-radius': 'var(--wb-radius)',
							}}
						>
							<div class="flex items-start justify-between gap-2">
								<h2 class="text-[15px] font-semibold" style={{ color: 'var(--wb-ink)' }}>
									{mod.name}
								</h2>
								<span class="text-[11px] font-mono shrink-0" style={{ color: 'var(--wb-accent)' }}>
									{mod.file}
								</span>
							</div>
							<p class="text-[13px] leading-relaxed" style={{ color: 'var(--wb-ink-muted)' }}>
								{mod.responsibilities}
							</p>
							<div
								class="p-2.5 text-[11px] font-mono overflow-x-auto border"
								style={{
									'background-color': 'var(--wb-surface-subtle)',
									'border-color': 'var(--wb-border)',
									'border-radius': '4px',
									color: 'var(--wb-ink)',
								}}
							>
								<div>{mod.publicSignature}</div>
								<div class="mt-1" style={{ color: 'var(--wb-ink-muted)' }}>
									Layer: {mod.effectService}
								</div>
							</div>
						</article>
					)}
				</For>
			</div>

			<Errored
				fallback={(err, reset) => (
					<div
						class="p-5 border text-[13px] flex items-center justify-between gap-3"
						style={{
							'background-color': 'var(--wb-surface)',
							'border-color': 'var(--wb-danger)',
							color: 'var(--wb-danger)',
							'border-radius': 'var(--wb-radius)',
						}}
					>
						<span>{err instanceof Error ? err.message : 'Unable to load Apify schemas.'}</span>
						<button
							type="button"
							onClick={() => reset()}
							class="px-3 py-1 border text-[12px] font-medium cursor-pointer"
							style={{
								'border-color': 'var(--wb-border)',
								color: 'var(--wb-ink)',
								'border-radius': '4px',
							}}
						>
							Retry
						</button>
					</div>
				)}
			>
				<Loading
					fallback={
						<div
							class="p-6 border text-[13px] font-mono"
							style={{
								'background-color': 'var(--wb-surface)',
								'border-color': 'var(--wb-border)',
								'border-radius': 'var(--wb-radius)',
								color: 'var(--wb-ink-muted)',
							}}
						>
							Loading Apify v4 specification files...
						</div>
					}
				>
					<SchemasInspector />
				</Loading>
			</Errored>
		</div>
	);
}
