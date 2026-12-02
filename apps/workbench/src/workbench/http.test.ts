import { describe, expect, it } from 'vite-plus/test';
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
