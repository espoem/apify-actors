// Formal TLA+ model directly verifying production guards from ../invariants.ts.
// Run via: bun run verify:tla

import {
	canAcceptRecord,
	canCommitChargedRecord,
	canEnqueueNextPage,
	canReserveCharge,
	canTriggerLanguageFallback,
} from '../invariants.ts';

const MAX_ITEMS = 3;
const MAX_CHARGE_CAP = 2;
const MAX_PAGES = 3;

let extracted = 0;
let pushed = 0;
let reserved = 0;
let charged = 0;
let page = 1;
let limitReached = false;
let fallbackTriggered = false;

export function enqueueNextPage(): void {
	if (canEnqueueNextPage(page, MAX_PAGES, extracted, MAX_ITEMS, limitReached)) {
		page += 1;
	}
}

export function finalizeRecord(): void {
	if (!canAcceptRecord(extracted, MAX_ITEMS, limitReached)) {
		return;
	}
	if (!canReserveCharge(reserved, 1, MAX_CHARGE_CAP)) {
		limitReached = true;
		return;
	}
	reserved += 1;
	if (!canCommitChargedRecord(1, false)) {
		return;
	}
	charged += 1;
	extracted += 1;
	pushed += 1;
}

export function triggerFallback(): void {
	if (!fallbackTriggered && canTriggerLanguageFallback(true, extracted, MAX_ITEMS, limitReached)) {
		fallbackTriggered = true;
	}
}

export const invBoundedExtracted = (): boolean => extracted <= MAX_ITEMS;
export const invNeverReserveOverCap = (): boolean => reserved <= MAX_CHARGE_CAP;
export const invNeverPushOverChargeCap = (): boolean => pushed <= MAX_CHARGE_CAP;
export const invPushedEqualsCharged = (): boolean => pushed === charged;
export const invBoundedPagination = (): boolean => page <= MAX_PAGES;
