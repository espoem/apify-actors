// Formal TLA+ model directly verifying production guards from ../invariants.ts.
// Run via: bun run verify:tla

import {
	canAcceptRecord,
	canAdvanceOffset,
	canAdvanceRegion,
	canCommitChargedRecord,
	canEmitRecruiterPii,
	canReserveCharge,
} from '../invariants.ts';

const MAX_ITEMS = 3;
const MAX_CHARGE_CAP = 2;
const PAGE_LIMIT = 50;
const OFFSET_CEILING = 100;
const MAX_REGIONS = 2;

let start = 0;
let regionIndex = 0;
let partitionByRegion = false;
let extractContacts = false;
let extracted = 0;
let pushed = 0;
let reserved = 0;
let charged = 0;
let piiEmitted = 0;
let limitReached = false;
let configured = false;

export function enablePartitioning(): void {
	if (!configured) {
		partitionByRegion = true;
		configured = true;
	}
}

export function enableContacts(): void {
	if (!configured) {
		extractContacts = true;
		configured = true;
	}
}

export function keepDefaults(): void {
	if (!configured) {
		configured = true;
	}
}

export function advanceOffset(): void {
	if (
		configured &&
		canAdvanceOffset(start, PAGE_LIMIT, OFFSET_CEILING, extracted, MAX_ITEMS, limitReached)
	) {
		start += PAGE_LIMIT;
	}
}

export function advanceRegion(): void {
	if (
		configured &&
		canAdvanceRegion(
			partitionByRegion,
			regionIndex,
			MAX_REGIONS,
			extracted,
			MAX_ITEMS,
			limitReached,
		)
	) {
		regionIndex += 1;
		start = 0;
	}
}

export function finalizeRecord(): void {
	if (!configured || !canAcceptRecord(extracted, MAX_ITEMS, limitReached)) {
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
	if (canEmitRecruiterPii(extractContacts)) {
		piiEmitted += 1;
	}
}

export const invOffsetWithinCeiling = (): boolean => start <= OFFSET_CEILING;
export const invRegionWithinBounds = (): boolean => regionIndex < MAX_REGIONS;
export const invNoRegionJumpWithoutOptIn = (): boolean => partitionByRegion || regionIndex === 0;
export const invNoPiiWithoutOptIn = (): boolean => extractContacts || piiEmitted === 0;
export const invBoundedExtracted = (): boolean => extracted <= MAX_ITEMS;
export const invNeverReserveOverCap = (): boolean => reserved <= MAX_CHARGE_CAP;
export const invNeverPushOverChargeCap = (): boolean => pushed <= MAX_CHARGE_CAP;
export const invPushedEqualsCharged = (): boolean => pushed === charged;
