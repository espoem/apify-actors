import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import middie from '@fastify/middie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { createServer as createViteServer } from 'vite-plus';
import {
	assertSafeTargetUrl,
	buildSearchUrls,
	parseActorInput,
	resolveLanguagePlan,
	runJobsCzScrape,
} from '@espoem/jobs-cz-actor';
import type { NormalizedJobRecord, RunTelemetrySummary } from '@espoem/jobs-cz-actor/contracts';
import {
	PZR_MAX_UNPARTITIONED_RESULTS,
	PZR_SECURITY_POLICY,
	compilePzrTargetUrls,
	parsePraceZaRohemInput,
	runPraceZaRohemScrape,
} from '@espoem/prace-za-rohem-actor';
import { exceedsPzrPaginationCeiling } from './src/workbench/invariants.ts';
import {
	type TargetActorId,
	adaptPzrRecordToWorkbenchRecord,
	adaptPzrTelemetryToWorkbenchTelemetry,
} from './src/workbench/state.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST?.trim() || '127.0.0.1';
const MAX_CONCURRENT_LIVE_SCRAPES = 2;
const APP_ROOT = import.meta.dirname;
const WORKSPACE_ROOT = path.resolve(APP_ROOT, '../..');

const ALLOWED_DOCS: Readonly<
	Record<string, { readonly title: string; readonly relativePath: string }>
> = {
	architecture: {
		title: 'Architecture & Mermaid Diagrams',
		relativePath: 'docs/ARCHITECTURE.md',
	},
	setup: {
		title: 'Apify Setup & Toolchain Guide',
		relativePath: 'docs/APIFY_SETUP.md',
	},
	runbook: {
		title: 'Operations Runbook',
		relativePath: 'docs/RUNBOOK.md',
	},
	security: {
		title: 'Security (STRIDE & OWASP Top 10)',
		relativePath: 'docs/SECURITY.md',
	},
	agents: {
		title: 'AGENTS.md Governance',
		relativePath: 'AGENTS.md',
	},
};

const ALLOWED_DOC_SLUGS = Object.keys(ALLOWED_DOCS);

interface ActorScrapeExecutionOptions {
	readonly mode: 'fixture' | 'live';
	readonly initialSeenJobIds: readonly string[];
	readonly onRecord?: (record: NormalizedJobRecord) => void;
	readonly onProgress?: (progress: {
		readonly phase: string;
		readonly pagesCrawled: number;
		readonly jobsDiscovered: number;
		readonly jobsExtracted: number;
	}) => void;
}

interface ActorScrapeExecutionResult {
	readonly actorId: TargetActorId;
	readonly input: unknown;
	readonly compiledUrls: readonly string[];
	readonly records: readonly NormalizedJobRecord[];
	readonly telemetry: RunTelemetrySummary;
}

interface ActorRegistryAdapter {
	readonly id: TargetActorId;
	readonly label: string;
	readonly schemas: Readonly<{
		readonly actor: string;
		readonly input: string;
		readonly dataset: string;
	}>;
	readonly validateInput: (rawInput: unknown) => unknown;
	readonly compilePreview: (rawInput: unknown) => Record<string, unknown>;
	readonly runScrape: (
		rawInput: unknown,
		options: ActorScrapeExecutionOptions,
	) => Promise<ActorScrapeExecutionResult>;
}

const ACTOR_REGISTRY: Readonly<Record<TargetActorId, ActorRegistryAdapter>> = {
	'jobs-cz': {
		id: 'jobs-cz',
		label: 'Jobs.cz',
		schemas: {
			actor: 'packages/jobs-cz-actor/.actor/actor.json',
			input: 'packages/jobs-cz-actor/.actor/input_schema.json',
			dataset: 'packages/jobs-cz-actor/.actor/dataset_schema.json',
		},
		validateInput: (rawInput) => parseActorInput(rawInput),
		compilePreview: (rawInput) => {
			const validated = parseActorInput(rawInput);
			const plan = resolveLanguagePlan(validated);
			const primaryTargets = buildSearchUrls(validated, plan.primary);
			const alternateTargets = plan.allowFallback ? buildSearchUrls(validated, plan.alternate) : [];

			const allTargets = [...primaryTargets, ...alternateTargets];
			const securityChecks = allTargets.map((target) => {
				try {
					assertSafeTargetUrl(target.url, { allowExternalHosts: false });
					return { ...target, safe: true };
				} catch (err) {
					return {
						...target,
						safe: false,
						reason: err instanceof Error ? err.message : 'Blocked by security policy',
					};
				}
			});

			return {
				actorId: 'jobs-cz',
				input: validated,
				languagePlan: plan,
				targets: securityChecks,
			};
		},
		runScrape: async (rawInput, options) => {
			const result = await runJobsCzScrape(rawInput, {
				mode: options.mode,
				initialSeenJobIds: options.initialSeenJobIds,
				onRecord: options.onRecord,
				onProgress: options.onProgress,
			});
			return {
				actorId: 'jobs-cz',
				...result,
			};
		},
	},
	'prace-za-rohem': {
		id: 'prace-za-rohem',
		label: 'Práce za Rohem',
		schemas: {
			actor: 'packages/prace-za-rohem-actor/.actor/actor.json',
			input: 'packages/prace-za-rohem-actor/.actor/input_schema.json',
			dataset: 'packages/prace-za-rohem-actor/.actor/dataset_schema.json',
		},
		validateInput: (rawInput) => parsePraceZaRohemInput(rawInput),
		compilePreview: (rawInput) => {
			const validated = parsePraceZaRohemInput(rawInput);
			const urls = compilePzrTargetUrls(validated);
			const securityChecks = urls.map((url) => {
				try {
					assertSafeTargetUrl(url, PZR_SECURITY_POLICY);
					return { url, safe: true };
				} catch (err) {
					return {
						url,
						safe: false,
						reason: err instanceof Error ? err.message : 'Blocked by security policy',
					};
				}
			});

			const estimatedNumFound =
				validated.maxItems > PZR_MAX_UNPARTITIONED_RESULTS ? validated.maxItems : null;
			const exceedsCeiling =
				estimatedNumFound !== null &&
				exceedsPzrPaginationCeiling(estimatedNumFound, validated.partitionByRegion);
			const warning = exceedsCeiling
				? `Unpartitioned queries cap at ${PZR_MAX_UNPARTITIONED_RESULTS} results (start <= 5000). Enable partitionByRegion across all 14 Czech kraje to bypass the ceiling.`
				: null;

			return {
				actorId: 'prace-za-rohem',
				input: validated,
				targets: securityChecks,
				paginationCeiling: PZR_MAX_UNPARTITIONED_RESULTS,
				estimatedNumFound,
				exceedsPaginationCeiling: exceedsCeiling,
				warning,
			};
		},
		runScrape: async (rawInput, options) => {
			const validated = parsePraceZaRohemInput(rawInput);
			const result = await runPraceZaRohemScrape(validated, {
				mode: options.mode,
				initialSeenJobIds: options.initialSeenJobIds,
				sleepImpl: options.mode === 'fixture' ? async () => {} : undefined,
				onRecord: options.onRecord
					? (record) => {
							options.onRecord?.(adaptPzrRecordToWorkbenchRecord(record));
						}
					: undefined,
				onProgress: options.onProgress
					? (snapshot) => {
							options.onProgress?.({
								phase: `Fetching Práce za Rohem API (page ${snapshot.pagesFetched})`,
								pagesCrawled: snapshot.pagesFetched,
								jobsDiscovered:
									snapshot.jobsExtracted + snapshot.duplicatesSkipped + snapshot.filteredOutCount,
								jobsExtracted: snapshot.jobsExtracted,
							});
						}
					: undefined,
			});

			const adaptedRecords = result.records.map(adaptPzrRecordToWorkbenchRecord);
			const contactsFound = adaptedRecords.filter(
				(record) => record.contactEmails.length > 0 || record.contactPhones.length > 0,
			).length;

			return {
				actorId: 'prace-za-rohem',
				input: result.input,
				compiledUrls: result.compiledUrls,
				records: adaptedRecords,
				telemetry: adaptPzrTelemetryToWorkbenchTelemetry(result.telemetry, contactsFound),
			};
		},
	},
};

function resolveActorId(raw: unknown): TargetActorId {
	if (raw === undefined || raw === null || raw === '') {
		return 'jobs-cz';
	}
	if (raw === 'jobs-cz' || raw === 'prace-za-rohem') {
		return raw;
	}
	const displayValue = typeof raw === 'string' ? raw : JSON.stringify(raw);
	throw new Error(`Unsupported actorId "${displayValue}". Expected "jobs-cz" or "prace-za-rohem".`);
}

// Sliding-window API rate limiter factory (scoped per server instance, bounded client map)
const SCRAPE_WINDOW_MS = 60_000;
const SCRAPE_MAX_REQUESTS_PER_WINDOW = 30;
const MAX_RATE_LIMIT_CLIENTS = 1_000;

function createApiRateLimitPreHandler() {
	const scrapeWindowHits = new Map<string, number[]>();
	return async function apiRateLimitPreHandler(
		req: FastifyRequest,
		reply: FastifyReply,
	): Promise<void> {
		const clientKey = req.ip || 'local';
		const now = Date.now();
		if (scrapeWindowHits.size >= MAX_RATE_LIMIT_CLIENTS && !scrapeWindowHits.has(clientKey)) {
			scrapeWindowHits.clear();
		}
		const history = (scrapeWindowHits.get(clientKey) ?? []).filter(
			(ts) => now - ts < SCRAPE_WINDOW_MS,
		);
		if (history.length >= SCRAPE_MAX_REQUESTS_PER_WINDOW) {
			reply.header('Retry-After', '10');
			await reply.code(429).send({
				error: 'Rate limit exceeded. Please wait briefly before running another scrape.',
			});
			return;
		}
		history.push(now);
		scrapeWindowHits.set(clientKey, history);
	};
}

function readConfinedWorkspaceFile(relativePath: string): Promise<string> {
	const resolved = path.resolve(WORKSPACE_ROOT, relativePath);
	const boundary = `${WORKSPACE_ROOT}${path.sep}`;
	if (!resolved.startsWith(boundary)) {
		return Promise.reject(new Error('Invalid path boundary'));
	}
	return fs.readFile(resolved, 'utf8');
}

const COMPILE_URLS_SCHEMA = {
	body: {
		type: 'object',
		additionalProperties: true,
	},
} as const;

const SCRAPE_REQUEST_SCHEMA = {
	body: {
		type: 'object',
		additionalProperties: false,
		properties: {
			actorId: { type: 'string', enum: ['jobs-cz', 'prace-za-rohem'] },
			input: { type: 'object', additionalProperties: true },
			mode: { type: 'string', enum: ['fixture', 'live'] },
			initialSeenJobIds: {
				type: 'array',
				maxItems: 5000,
				items: { type: 'string', maxLength: 64 },
			},
		},
	},
} as const;

const DOC_PARAMS_SCHEMA = {
	params: {
		type: 'object',
		required: ['slug'],
		additionalProperties: false,
		properties: {
			slug: { type: 'string', enum: ALLOWED_DOC_SLUGS },
		},
	},
} as const;

interface ScrapeRequestBody {
	readonly actorId?: TargetActorId;
	readonly input?: unknown;
	readonly mode?: 'fixture' | 'live';
	readonly initialSeenJobIds?: readonly string[];
}

interface DocRouteParams {
	readonly slug: string;
}

interface SchemasQuerystring {
	readonly actor?: string;
}

export async function createWorkbenchServer(options?: {
	readonly registerFrontend?: boolean;
}): Promise<FastifyInstance> {
	const registerFrontend = options?.registerFrontend ?? false;
	const app = Fastify({
		logger: false,
		bodyLimit: 100 * 1024,
		trustProxy: false,
	});
	const apiRateLimitPreHandler = createApiRateLimitPreHandler();

	app.addHook('onSend', async (_req, reply, payload) => {
		reply.header('X-Content-Type-Options', 'nosniff');
		reply.header('Referrer-Policy', 'no-referrer');
		reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
		return payload;
	});

	app.setErrorHandler((error, _req, reply) => {
		const fastifyError = error as {
			readonly validation?: unknown;
			readonly statusCode?: number;
			readonly message?: string;
		};
		if (fastifyError.validation) {
			void reply.code(400).send({ error: 'Invalid request payload.' });
			return;
		}
		const statusCode =
			typeof fastifyError.statusCode === 'number' && fastifyError.statusCode >= 400
				? fastifyError.statusCode
				: 500;
		void reply.code(statusCode).send({
			error:
				statusCode >= 500
					? 'Internal server error.'
					: (fastifyError.message ?? 'Request rejected.'),
		});
	});

	app.get('/api/health', async () => ({
		status: 'ok',
		runtime: 'fastify-v5-vite-plus-apify-v4-crawlee-v4-effect-v4',
		actors: Object.keys(ACTOR_REGISTRY),
		timestamp: new Date().toISOString(),
	}));

	app.post('/api/compile-urls', { schema: COMPILE_URLS_SCHEMA }, async (req, reply) => {
		try {
			const rawBody = (req.body ?? {}) as Record<string, unknown>;
			const actorId = resolveActorId(rawBody.actorId);
			const adapter = ACTOR_REGISTRY[actorId];

			let rawInput: unknown;
			if ('input' in rawBody && rawBody.input !== undefined) {
				rawInput = rawBody.input;
			} else if ('actorId' in rawBody) {
				rawInput = Object.fromEntries(Object.entries(rawBody).filter(([key]) => key !== 'actorId'));
			} else {
				rawInput = rawBody;
			}

			return adapter.compilePreview(rawInput);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Invalid input payload';
			return reply.code(400).send({ error: message });
		}
	});

	interface BackgroundScrapeJob {
		actorId: TargetActorId;
		status: 'running' | 'succeeded' | 'failed';
		mode: 'fixture' | 'live';
		startedAt: number;
		phase: string;
		pagesCrawled: number;
		jobsDiscovered: number;
		jobsExtracted: number;
		records: NormalizedJobRecord[];
		telemetry: RunTelemetrySummary | null;
		compiledUrls: readonly string[];
		error: string | null;
	}

	const backgroundJobs = new Map<string, BackgroundScrapeJob>();
	const MAX_BACKGROUND_JOBS = 20;

	app.post<{ Body: ScrapeRequestBody }>(
		'/api/scrape/start',
		{
			schema: SCRAPE_REQUEST_SCHEMA,
			preHandler: apiRateLimitPreHandler,
		},
		async (req, reply) => {
			const body = req.body ?? {};
			const mode = body.mode === 'live' ? 'live' : 'fixture';
			const initialSeenJobIds = Array.isArray(body.initialSeenJobIds)
				? body.initialSeenJobIds.filter((item): item is string => typeof item === 'string')
				: [];

			let actorId: TargetActorId;
			try {
				actorId = resolveActorId(body.actorId);
				ACTOR_REGISTRY[actorId].validateInput(body.input ?? {});
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Invalid scrape input payload.';
				return reply.code(400).send({ error: message });
			}

			if (mode === 'live') {
				let runningLive = 0;
				for (const existing of backgroundJobs.values()) {
					if (existing.status === 'running' && existing.mode === 'live') {
						runningLive += 1;
					}
				}
				if (runningLive >= MAX_CONCURRENT_LIVE_SCRAPES) {
					return reply.code(429).send({
						error: `Maximum ${MAX_CONCURRENT_LIVE_SCRAPES} concurrent live scrapes already running. Please wait for an active run to finish.`,
					});
				}
			}

			if (backgroundJobs.size >= MAX_BACKGROUND_JOBS) {
				const oldestKey = backgroundJobs.keys().next().value;
				if (oldestKey) backgroundJobs.delete(oldestKey);
			}

			const adapter = ACTOR_REGISTRY[actorId];
			const jobId = crypto.randomUUID();
			const job: BackgroundScrapeJob = {
				actorId,
				status: 'running',
				mode,
				startedAt: Date.now(),
				phase:
					mode === 'live'
						? `Connecting to ${adapter.label}`
						: `Running ${adapter.label} fixture pipeline`,
				pagesCrawled: 0,
				jobsDiscovered: 0,
				jobsExtracted: 0,
				records: [],
				telemetry: null,
				compiledUrls: [],
				error: null,
			};
			backgroundJobs.set(jobId, job);

			void adapter
				.runScrape(body.input ?? {}, {
					mode,
					initialSeenJobIds,
					onRecord: (record) => {
						job.records.push(record);
						job.jobsExtracted = job.records.length;
					},
					onProgress: (progress) => {
						job.phase = progress.phase;
						job.pagesCrawled = progress.pagesCrawled;
						job.jobsDiscovered = progress.jobsDiscovered;
						job.jobsExtracted = progress.jobsExtracted;
					},
				})
				.then((result) => {
					job.status = 'succeeded';
					job.phase = 'Done scraping';
					job.records = [...result.records];
					job.telemetry = result.telemetry;
					job.compiledUrls = result.compiledUrls;
					job.pagesCrawled = result.telemetry.pagesCrawled;
					job.jobsDiscovered = result.telemetry.jobsDiscovered;
					job.jobsExtracted = result.telemetry.jobsExtracted;
				})
				.catch((error: unknown) => {
					job.status = 'failed';
					job.phase = 'Failed';
					job.error = error instanceof Error ? error.message : 'Scrape execution failed';
				});

			return reply.code(202).send({
				jobId,
				actorId,
				status: job.status,
				mode: job.mode,
				startedAt: job.startedAt,
			});
		},
	);

	app.get<{ Params: { readonly jobId: string } }>(
		'/api/scrape/status/:jobId',
		async (req, reply) => {
			const job = backgroundJobs.get(req.params.jobId);
			if (!job) {
				return reply.code(404).send({ error: 'Scrape job not found.' });
			}
			return job;
		},
	);

	app.post<{ Body: ScrapeRequestBody }>(
		'/api/scrape',
		{
			schema: SCRAPE_REQUEST_SCHEMA,
			preHandler: apiRateLimitPreHandler,
		},
		async (req, reply) => {
			try {
				const body = req.body ?? {};
				const actorId = resolveActorId(body.actorId);
				const mode = body.mode === 'live' ? 'live' : 'fixture';
				const initialSeenJobIds = Array.isArray(body.initialSeenJobIds)
					? body.initialSeenJobIds.filter((item): item is string => typeof item === 'string')
					: [];

				return await ACTOR_REGISTRY[actorId].runScrape(body.input ?? {}, {
					mode,
					initialSeenJobIds,
				});
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Scrape execution failed';
				return reply.code(400).send({ error: message });
			}
		},
	);

	app.get<{ Params: DocRouteParams }>(
		'/api/docs/:slug',
		{ schema: DOC_PARAMS_SCHEMA },
		async (req, reply) => {
			const slug = req.params.slug.toLowerCase();
			const entry = ALLOWED_DOCS[slug];
			if (!entry) {
				return reply.code(404).send({ error: 'Requested documentation slug does not exist.' });
			}

			try {
				const content = await readConfinedWorkspaceFile(entry.relativePath);
				return {
					slug,
					title: entry.title,
					path: entry.relativePath,
					content,
				};
			} catch {
				return reply.code(500).send({ error: 'Unable to read documentation file.' });
			}
		},
	);

	app.get<{ Querystring: SchemasQuerystring }>('/api/schemas', async (req, reply) => {
		let actorId: TargetActorId;
		try {
			actorId = resolveActorId(req.query.actor);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Invalid actor query parameter.';
			return reply.code(400).send({ error: message });
		}

		const schemas = ACTOR_REGISTRY[actorId].schemas;
		try {
			const [actorRaw, inputRaw, datasetRaw] = await Promise.all([
				readConfinedWorkspaceFile(schemas.actor),
				readConfinedWorkspaceFile(schemas.input),
				readConfinedWorkspaceFile(schemas.dataset),
			]);
			return {
				actorId,
				actor: JSON.parse(actorRaw) as unknown,
				input: JSON.parse(inputRaw) as unknown,
				dataset: JSON.parse(datasetRaw) as unknown,
			};
		} catch {
			return reply.code(500).send({ error: 'Unable to load Apify Actor schema files.' });
		}
	});

	if (registerFrontend) {
		if (process.env.NODE_ENV === 'production') {
			const distDir = path.resolve(APP_ROOT, 'dist');
			await app.register(fastifyStatic, {
				root: distDir,
				prefix: '/',
			});
			app.setNotFoundHandler(async (req, reply) => {
				if (req.url.startsWith('/api/')) {
					return reply.code(404).send({ error: 'API route not found.' });
				}
				return reply.sendFile('index.html');
			});
		} else {
			await app.register(middie);
			const vite = await createViteServer({
				server: { middlewareMode: true },
				appType: 'spa',
			});
			app.use((req, res, next) => {
				if (req.url?.startsWith('/api/')) {
					next();
					return;
				}
				vite.middlewares(req, res, next);
			});
			app.setNotFoundHandler(async (req, reply) => {
				if (req.url.startsWith('/api/')) {
					return reply.code(404).send({ error: 'API route not found.' });
				}
				return reply.code(404).send('Not Found');
			});
		}
	}

	return app;
}

const isMainModule =
	process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
	void createWorkbenchServer({ registerFrontend: true }).then(async (app) => {
		await app.listen({ port: PORT, host: HOST });
		console.log(`Apify Actor Workbench (Fastify v5 + Vite+) running at http://${HOST}:${PORT}`);
	});
}
