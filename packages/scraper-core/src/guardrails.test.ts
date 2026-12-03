import { Effect } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import {
	isWithinIncrementalWindow,
	makeChargeMeter,
	makeInMemoryDeduplicationStore,
} from './guardrails.ts';

describe('scraper-core guardrails', () => {
	it('tracks seen IDs in DeduplicationStore', async () => {
		const store = makeInMemoryDeduplicationStore(['id-1']);
		expect(await Effect.runPromise(store.hasSeen('id-1'))).toBe(true);
		expect(await Effect.runPromise(store.hasSeen('id-2'))).toBe(false);

		await Effect.runPromise(store.markSeen('id-2'));
		expect(await Effect.runPromise(store.hasSeen('id-2'))).toBe(true);
		expect(await Effect.runPromise(store.size())).toBe(2);
		expect(await Effect.runPromise(store.exportIds())).toEqual(['id-1', 'id-2']);
	});

	it('enforces maxEventsCap atomically across concurrent ChargeMeter calls', async () => {
		const meter = makeChargeMeter({
			enabled: true,
			maxEventsCap: 2,
		});

		const results = await Promise.all([
			Effect.runPromise(meter.charge('listing-scraped', 1)),
			Effect.runPromise(meter.charge('listing-scraped', 1)),
			Effect.runPromise(meter.charge('listing-scraped', 1)),
		]);

		const chargedSum = results.reduce((sum, r) => sum + r.chargedCount, 0);
		expect(chargedSum).toBe(2);
		expect(results.some((r) => r.eventChargeLimitReached)).toBe(true);
		expect(await Effect.runPromise(meter.isLimitReached())).toBe(true);

		const ledger = await Effect.runPromise(meter.getLedger());
		expect(ledger).toEqual({
			enabled: true,
			limitReached: true,
			events: { 'listing-scraped': 2 },
			totalEvents: 2,
		});
	});

	it('handles disabled ChargeMeter as no-op', async () => {
		const meter = makeChargeMeter({ enabled: false });
		const res = await Effect.runPromise(meter.charge('listing-scraped', 1));
		expect(res).toEqual({ chargedCount: 0, eventChargeLimitReached: false });
		expect(await Effect.runPromise(meter.getLedger())).toEqual({
			enabled: false,
			limitReached: false,
			events: {},
			totalEvents: 0,
		});
	});

	it('evaluates incremental freshness windows using the freshest of publishedAt and updatedAt', () => {
		const nowMs = Date.UTC(2026, 5, 10, 12, 0, 0);
		const oldPublished = new Date(nowMs - 20 * 86_400_000).toISOString();
		const recentUpdated = new Date(nowMs - 2 * 86_400_000).toISOString();

		expect(isWithinIncrementalWindow(oldPublished, 7, nowMs)).toBe(false);
		expect(isWithinIncrementalWindow(oldPublished, 7, nowMs, recentUpdated)).toBe(true);
		expect(isWithinIncrementalWindow(oldPublished, 0, nowMs)).toBe(true);
		expect(isWithinIncrementalWindow(null, 7, nowMs)).toBe(true);
	});
});
