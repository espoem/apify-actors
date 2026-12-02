import { Context, Effect, Layer } from 'effect';
import type { PpeChargeLedger } from './contracts.ts';

export interface DeduplicationStoreApi {
	readonly hasSeen: (jobId: string) => Effect.Effect<boolean>;
	readonly markSeen: (jobId: string) => Effect.Effect<void>;
	readonly size: () => Effect.Effect<number>;
	readonly exportIds: () => Effect.Effect<readonly string[]>;
}

export class DeduplicationStore extends Context.Service<
	DeduplicationStore,
	DeduplicationStoreApi
>()('jobs-cz/DeduplicationStore') {}

export function makeInMemoryDeduplicationStore(
	initialIds: readonly string[] = [],
): DeduplicationStoreApi {
	const seen = new Set<string>(initialIds);
	return {
		hasSeen: (jobId: string) => Effect.sync(() => seen.has(jobId)),
		markSeen: (jobId: string) =>
			Effect.sync(() => {
				seen.add(jobId);
			}),
		size: () => Effect.sync(() => seen.size),
		exportIds: () => Effect.sync(() => Array.from(seen)),
	};
}

export function makeInMemoryDeduplicationLayer(
	initialIds: readonly string[] = [],
): Layer.Layer<DeduplicationStore> {
	return Layer.succeed(DeduplicationStore, makeInMemoryDeduplicationStore(initialIds));
}

export interface ChargeAttemptResult {
	readonly chargedCount: number;
	readonly eventChargeLimitReached: boolean;
}

export type ExternalChargeCallback = (
	eventName: string,
	count: number,
) => Promise<ChargeAttemptResult>;

export interface ChargeMeterApi {
	readonly charge: (eventName: string, count?: number) => Effect.Effect<ChargeAttemptResult>;
	readonly isLimitReached: () => Effect.Effect<boolean>;
	readonly getLedger: () => Effect.Effect<PpeChargeLedger>;
}

export class ChargeMeter extends Context.Service<ChargeMeter, ChargeMeterApi>()(
	'jobs-cz/ChargeMeter',
) {}

export const PPE_EVENTS = {
	JOB_LISTING_SCRAPED: 'job-listing-scraped',
	EXTERNAL_ATS_ENRICHED: 'external-ats-enriched',
} as const;

export function makeChargeMeter(options: {
	readonly enabled: boolean;
	readonly maxEventsCap?: number;
	readonly externalCharge?: ExternalChargeCallback;
}): ChargeMeterApi {
	const events: Record<string, number> = {};
	let totalEvents = 0;
	let limitReached = false;

	return {
		charge: (eventName: string, count: number = 1) =>
			Effect.promise(async () => {
				if (!options.enabled) {
					return { chargedCount: 0, eventChargeLimitReached: false };
				}
				if (limitReached) {
					return { chargedCount: 0, eventChargeLimitReached: true };
				}

				if (options.maxEventsCap !== undefined && totalEvents + count > options.maxEventsCap) {
					limitReached = true;
					return { chargedCount: 0, eventChargeLimitReached: true };
				}

				if (options.externalCharge) {
					const result = await options.externalCharge(eventName, count);
					events[eventName] = (events[eventName] ?? 0) + result.chargedCount;
					totalEvents += result.chargedCount;
					if (result.eventChargeLimitReached) {
						limitReached = true;
					}
					return result;
				}

				events[eventName] = (events[eventName] ?? 0) + count;
				totalEvents += count;
				return { chargedCount: count, eventChargeLimitReached: false };
			}),

		isLimitReached: () => Effect.sync(() => limitReached),

		getLedger: () =>
			Effect.sync(() => ({
				enabled: options.enabled,
				limitReached,
				events: { ...events },
				totalEvents,
			})),
	};
}

export function makeChargeMeterLayer(options: {
	readonly enabled: boolean;
	readonly maxEventsCap?: number;
	readonly externalCharge?: ExternalChargeCallback;
}): Layer.Layer<ChargeMeter> {
	return Layer.succeed(ChargeMeter, makeChargeMeter(options));
}

export function isWithinIncrementalWindow(
	publishedAtIso: string | null,
	publishedWithinDays: number,
	nowMs: number = Date.now(),
	updatedAtIso?: string | null,
): boolean {
	if (publishedWithinDays <= 0) return true;
	const timestamps = [publishedAtIso, updatedAtIso]
		.map((v) => (v ? Date.parse(v) : Number.NaN))
		.filter((ms) => !Number.isNaN(ms));
	if (timestamps.length === 0) return true;
	const freshestMs = Math.max(...timestamps);
	const cutoffMs = nowMs - publishedWithinDays * 86_400_000;
	return freshestMs >= cutoffMs;
}
