import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { FastifyInstance } from 'fastify';
import { createWorkbenchServer } from '../../server.ts';
import { readJsonResponse } from './http.ts';

describe('readJsonResponse', () => {
	it('parses valid JSON responses', async () => {
		const res = new Response(JSON.stringify({ ok: true, count: 3 }), { status: 200 });
		await expect(readJsonResponse<{ ok: boolean; count: number }>(res)).resolves.toEqual({
			ok: true,
			count: 3,
		});
	});

	it('throws a descriptive error on empty 200 response instead of Unexpected end of JSON input', async () => {
		const res = new Response('', { status: 200 });
		await expect(readJsonResponse(res)).rejects.toThrow('Empty JSON response from server (200)');
	});

	it('throws HTTP status error on empty 502 response', async () => {
		const res = new Response('', { status: 502, statusText: 'Bad Gateway' });
		await expect(readJsonResponse(res)).rejects.toThrow('Request failed (502 Bad Gateway)');
	});

	it('extracts JSON error message on 4xx/5xx responses', async () => {
		const res = new Response(JSON.stringify({ error: 'Rate limit exceeded' }), { status: 429 });
		await expect(readJsonResponse(res)).rejects.toThrow('Rate limit exceeded');
	});

	it('handles non-JSON HTML error responses gracefully', async () => {
		const res = new Response('<!doctype html><html><body>Not Found</body></html>', {
			status: 404,
		});
		await expect(readJsonResponse(res)).rejects.toThrow('Request failed (404)');
	});
});

describe('Fastify v5 Multi-Actor Bridge (server.inject)', () => {
	let app: FastifyInstance;

	beforeAll(async () => {
		app = await createWorkbenchServer({ registerFrontend: false });
		await app.ready();
	});

	afterAll(async () => {
		await app.close();
	});

	it('serves /api/health with security headers and registered actors', async () => {
		const res = await app.inject({ method: 'GET', url: '/api/health' });
		expect(res.statusCode).toBe(200);
		expect(res.headers['x-content-type-options']).toBe('nosniff');
		expect(res.headers['referrer-policy']).toBe('no-referrer');
		expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');

		const body = res.json<{ status: string; actors: string[] }>();
		expect(body.status).toBe('ok');
		expect(body.actors).toEqual(['jobs-cz', 'prace-za-rohem']);
	});

	it('compiles URLs for jobs-cz (default backwards-compatible) and prace-za-rohem with ceiling warning', async () => {
		// Backwards-compatible Jobs.cz request without actorId
		const jobsRes = await app.inject({
			method: 'POST',
			url: '/api/compile-urls',
			payload: { searchQueries: ['TypeScript'], locations: ['Praha'] },
		});
		expect(jobsRes.statusCode).toBe(200);
		const jobsBody = jobsRes.json<{
			actorId: string;
			targets: { url: string; safe: boolean }[];
		}>();
		expect(jobsBody.actorId).toBe('jobs-cz');
		expect(jobsBody.targets.length).toBeGreaterThan(0);
		expect(jobsBody.targets.every((t) => t.safe)).toBe(true);

		// Práce za Rohem request exceeding 5050 unpartitioned ceiling
		const pzrWarnRes = await app.inject({
			method: 'POST',
			url: '/api/compile-urls',
			payload: {
				actorId: 'prace-za-rohem',
				input: {
					searchQueries: ['skladník'],
					regions: ['hlavni-mesto-praha'],
					radiusKm: 25,
					maxItems: 6000,
					partitionByRegion: false,
				},
			},
		});
		expect(pzrWarnRes.statusCode).toBe(200);
		const pzrWarnBody = pzrWarnRes.json<{
			actorId: string;
			targets: { url: string; safe: boolean }[];
			exceedsPaginationCeiling: boolean;
			warning: string | null;
		}>();
		expect(pzrWarnBody.actorId).toBe('prace-za-rohem');
		expect(pzrWarnBody.targets[0]?.url).toContain('/backend-api/web/search/for_web');
		expect(pzrWarnBody.targets.every((t) => t.safe)).toBe(true);
		expect(pzrWarnBody.exceedsPaginationCeiling).toBe(true);
		expect(pzrWarnBody.warning).toContain('5050');

		// Práce za Rohem request with partitionByRegion: true clears warning and emits 14 region targets
		const pzrPartRes = await app.inject({
			method: 'POST',
			url: '/api/compile-urls',
			payload: {
				actorId: 'prace-za-rohem',
				input: {
					maxItems: 6000,
					partitionByRegion: true,
				},
			},
		});
		expect(pzrPartRes.statusCode).toBe(200);
		const pzrPartBody = pzrPartRes.json<{
			targets: { url: string; safe: boolean }[];
			exceedsPaginationCeiling: boolean;
			warning: string | null;
		}>();
		expect(pzrPartBody.targets).toHaveLength(14);
		expect(pzrPartBody.exceedsPaginationCeiling).toBe(false);
		expect(pzrPartBody.warning).toBeNull();

		// Invalid actorId rejected with 400
		const badRes = await app.inject({
			method: 'POST',
			url: '/api/compile-urls',
			payload: { actorId: 'unknown-actor', input: {} },
		});
		expect(badRes.statusCode).toBe(400);
	});

	it('executes /api/scrape in fixture mode for both jobs-cz and prace-za-rohem', async () => {
		const jobsRes = await app.inject({
			method: 'POST',
			url: '/api/scrape',
			payload: {
				mode: 'fixture',
				input: { searchQueries: ['TypeScript'], locations: ['Praha'] },
			},
		});
		expect(jobsRes.statusCode).toBe(200);
		const jobsBody = jobsRes.json<{ actorId: string; records: unknown[] }>();
		expect(jobsBody.actorId).toBe('jobs-cz');
		expect(jobsBody.records.length).toBeGreaterThan(0);

		const pzrRes = await app.inject({
			method: 'POST',
			url: '/api/scrape',
			payload: {
				actorId: 'prace-za-rohem',
				mode: 'fixture',
				input: { locations: ['Praha'], radiusKm: 20, maxItems: 10 },
			},
		});
		expect(pzrRes.statusCode).toBe(200);
		const pzrBody = pzrRes.json<{
			actorId: string;
			records: { jobId: string; title: string }[];
			compiledUrls: string[];
		}>();
		expect(pzrBody.actorId).toBe('prace-za-rohem');
		expect(pzrBody.records.length).toBeGreaterThan(0);
		expect(pzrBody.compiledUrls[0]).toContain('/backend-api/web/search/for_web');
	});

	it('runs background /api/scrape/start and /api/scrape/status/:jobId for both actors', async () => {
		for (const actorId of ['jobs-cz', 'prace-za-rohem'] as const) {
			const startRes = await app.inject({
				method: 'POST',
				url: '/api/scrape/start',
				payload: {
					actorId,
					mode: 'fixture',
					input: actorId === 'jobs-cz' ? { searchQueries: ['TypeScript'] } : { maxItems: 5 },
				},
			});
			expect(startRes.statusCode).toBe(202);
			const started = startRes.json<{ jobId: string; actorId: string; status: string }>();
			expect(started.actorId).toBe(actorId);

			let finalStatus: {
				actorId: string;
				status: string;
				records: unknown[];
				telemetry: unknown;
			} | null = null;
			for (let attempt = 0; attempt < 25; attempt += 1) {
				const pollRes = await app.inject({
					method: 'GET',
					url: `/api/scrape/status/${encodeURIComponent(started.jobId)}`,
				});
				expect(pollRes.statusCode).toBe(200);
				finalStatus = pollRes.json();
				if (finalStatus?.status !== 'running') break;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}

			expect(finalStatus?.status).toBe('succeeded');
			expect(finalStatus?.actorId).toBe(actorId);
			expect(finalStatus?.records.length).toBeGreaterThan(0);
			expect(finalStatus?.telemetry).not.toBeNull();
		}
	});

	it('serves /api/schemas for default jobs-cz, explicit prace-za-rohem, and rejects invalid actors', async () => {
		const defaultRes = await app.inject({ method: 'GET', url: '/api/schemas' });
		expect(defaultRes.statusCode).toBe(200);
		const defaultBody = defaultRes.json<{ actorId: string; actor: { name: string } }>();
		expect(defaultBody.actorId).toBe('jobs-cz');
		expect(defaultBody.actor.name).toBe('jobs-cz-scraper');

		const pzrRes = await app.inject({
			method: 'GET',
			url: '/api/schemas?actor=prace-za-rohem',
		});
		expect(pzrRes.statusCode).toBe(200);
		const pzrBody = pzrRes.json<{ actorId: string; actor: { name: string }; input: unknown }>();
		expect(pzrBody.actorId).toBe('prace-za-rohem');
		expect(pzrBody.actor.name).toContain('prace-za-rohem');
		expect(pzrBody.input).toBeTruthy();

		const invalidRes = await app.inject({
			method: 'GET',
			url: '/api/schemas?actor=not-a-real-actor',
		});
		expect(invalidRes.statusCode).toBe(400);
	});
});
