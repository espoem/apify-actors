import { Context, Effect, Layer } from 'effect';
import type { PpeChargeLedger } from './contracts.ts';
import { canReserveCharge } from './invariants.ts';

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

type ChargeMeterState =
	| { readonly tag: 'disabled' }
	| { readonly tag: 'active'; reservedEvents: number; chargedEvents: number }
	| { readonly tag: 'exhausted'; chargedEvents: number };

export function makeChargeMeter(options: {
	readonly enabled: boolean;
	readonly maxEventsCap?: number;
	readonly externalCharge?: ExternalChargeCallback;
}): ChargeMeterApi {
	const events: Record<string, number> = {};
	let state: ChargeMeterState = options.enabled
		? { tag: 'active', reservedEvents: 0, chargedEvents: 0 }
		: { tag: 'disabled' };
	const getState = (): ChargeMeterState => state;

	return {
		charge: (eventName: string, count: number = 1) =>
			Effect.promise(async () => {
				if (state.tag === 'disabled') {
					return { chargedCount: 0, eventChargeLimitReached: false };
				}
				if (state.tag === 'exhausted') {
					return { chargedCount: 0, eventChargeLimitReached: true };
				}

				// Reserve synchronously before any async externalCharge so concurrent callers cannot overshoot cap
				if (
					options.maxEventsCap !== undefined &&
					!canReserveCharge(state.reservedEvents, count, options.maxEventsCap)
				) {
					state = { tag: 'exhausted', chargedEvents: state.chargedEvents };
					return { chargedCount: 0, eventChargeLimitReached: true };
				}

				const activeState = state;
				activeState.reservedEvents += count;

				if (options.externalCharge) {
					const result = await options.externalCharge(eventName, count);
					events[eventName] = (events[eventName] ?? 0) + result.chargedCount;
					const currentState = getState();
					const prevCharged = currentState.tag === 'disabled' ? 0 : currentState.chargedEvents;
					const newCharged = prevCharged + result.chargedCount;
					if (currentState.tag === 'active') {
						currentState.chargedEvents = newCharged;
						currentState.reservedEvents -= Math.max(0, count - result.chargedCount);
					}
					if (result.eventChargeLimitReached || currentState.tag === 'exhausted') {
						state = { tag: 'exhausted', chargedEvents: newCharged };
					}
					return result;
				}

				events[eventName] = (events[eventName] ?? 0) + count;
				activeState.chargedEvents += count;
				return { chargedCount: count, eventChargeLimitReached: false };
			}),

		isLimitReached: () => Effect.sync(() => state.tag === 'exhausted'),

		getLedger: () =>
			Effect.sync(() => ({
				enabled: state.tag !== 'disabled',
				limitReached: state.tag === 'exhausted',
				events: { ...events },
				totalEvents: state.tag === 'disabled' ? 0 : state.chargedEvents,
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
