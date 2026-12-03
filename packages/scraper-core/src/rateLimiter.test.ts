import { Effect } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import {
	DEFAULT_FRIENDLY_USER_AGENT,
	MAX_RETRY_AFTER_MS,
	computeBackoffMs,
	makeFriendlyRateLimiter,
	parseRetryAfterMs,
} from './rateLimiter.ts';

describe('scraper-core rateLimiter', () => {
	it('enforces per-host monotonic spacing and jitter without cross-host blocking', async () => {
		let clockMs = 1_000;
		const sleeps: number[] = [];
		const limiter = makeFriendlyRateLimiter({
			minDelayMs: 350,
			jitterRatio: 0.2,
			maxBackoffMs: 10_000,
			userAgent: 'CustomScraperBot/2.0 (+https://example.cz)',
			nowImpl: () => clockMs,
			randomImpl: () => 0.5,
			sleepImpl: async (ms) => {
				sleeps.push(ms);
				clockMs += ms;
			},
		});

		expect(limiter.userAgent).toBe('CustomScraperBot/2.0 (+https://example.cz)');

		const firstWait = await Effect.runPromise(limiter.acquireSlot('api.example.cz'));
		expect(firstWait).toBe(0);

		const secondWait = await Effect.runPromise(limiter.acquireSlot('api.example.cz'));
		// 350ms base + round(350 * 0.2 * 0.5) = 385ms
		expect(secondWait).toBe(385);
		expect(sleeps).toEqual([385]);

		// Different host should not be blocked by api.example.cz
		const otherHostWait = await Effect.runPromise(limiter.acquireSlot('cdn.example.cz'));
		expect(otherHostWait).toBe(0);

		const stats = await Effect.runPromise(limiter.getStats());
		expect(stats).toEqual({
			totalAcquisitions: 3,
			totalDelayMs: 385,
			rateLimitEvents: 0,
		});
	});

	it('falls back to default friendly userAgent when omitted', () => {
		const limiter = makeFriendlyRateLimiter({
			minDelayMs: 350,
			jitterRatio: 0,
			maxBackoffMs: 5_000,
		});
		expect(limiter.userAgent).toBe(DEFAULT_FRIENDLY_USER_AGENT);
	});

	it('caps Retry-After parsing at 120s and applies exponential backoff on 429', async () => {
		expect(MAX_RETRY_AFTER_MS).toBe(120_000);
		expect(parseRetryAfterMs('30')).toBe(30_000);
		expect(parseRetryAfterMs('999')).toBe(120_000);

		const nowMs = Date.UTC(2026, 0, 1, 12, 0, 0);
		const futureHttpDate = new Date(nowMs + 45_000).toUTCString();
		expect(parseRetryAfterMs(futureHttpDate, nowMs)).toBe(45_000);
		expect(parseRetryAfterMs('invalid-header', nowMs)).toBeNull();

		expect(computeBackoffMs(500, 0, '5', 30_000, 0)).toBe(5_000);
		expect(computeBackoffMs(500, 2, null, 30_000, 0)).toBe(2_000);
		expect(computeBackoffMs(500, 10, null, 4_000, 0)).toBe(4_000);

		let clockMs = 10_000;
		const sleeps: number[] = [];
		const limiter = makeFriendlyRateLimiter({
			minDelayMs: 350,
			jitterRatio: 0,
			maxBackoffMs: 10_000,
			nowImpl: () => clockMs,
			randomImpl: () => 0,
			sleepImpl: async (ms) => {
				sleeps.push(ms);
				clockMs += ms;
			},
		});

		const backoffMs = await Effect.runPromise(limiter.recordRateLimit('api.example.cz', 1, '2'));
		expect(backoffMs).toBe(2_000);

		const nextWait = await Effect.runPromise(limiter.acquireSlot('api.example.cz'));
		expect(nextWait).toBe(2_000);
		expect(sleeps).toEqual([2_000]);
	});
});
