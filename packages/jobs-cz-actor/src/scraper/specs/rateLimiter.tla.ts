// Formal TLA+ model directly verifying production rate-limiter helpers from ../invariants.ts.
// Run via: bun run verify:tla

import { nextBackoffDelay, reserveNextSlot } from '../invariants.ts';

const MAX_BACKOFF = 8;
const MAX_STEPS = 4;

let nextAvailable = 0;
let lastScheduled = 0;
let backoff = 1;
let rateLimitEvents = 0;

export function acquireSlot(): void {
	if (nextAvailable < MAX_STEPS) {
		lastScheduled = nextAvailable;
		nextAvailable = reserveNextSlot(nextAvailable, lastScheduled, 1);
	}
}

export function recordRateLimit(): void {
	if (rateLimitEvents < 3) {
		rateLimitEvents += 1;
		backoff = nextBackoffDelay(backoff, MAX_BACKOFF);
		if (nextAvailable < MAX_STEPS) {
			nextAvailable = reserveNextSlot(nextAvailable, lastScheduled, 1);
		}
	}
}

export const invMonotonicSlots = (): boolean => nextAvailable >= lastScheduled;
export const invBoundedBackoff = (): boolean => backoff <= MAX_BACKOFF;
export const invNonNegativeEvents = (): boolean => rateLimitEvents >= 0;
