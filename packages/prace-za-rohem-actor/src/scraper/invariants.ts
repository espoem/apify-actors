// Pure finite-state transition guards shared directly by production scraper modules
// AND formally model-checked by TLA+ specs in ./specs/*.tla.ts (`bun run verify:tla`).

export {
	canAcceptRecord,
	canCommitChargedRecord,
	canFollowRedirectHop,
	canReserveCharge,
	isWithinResponseSizeLimit,
	nextBackoffDelay,
	reserveNextSlot,
} from '@espoem/scraper-core/invariants';

/** Hard Práce za Rohem search endpoint offset ceiling (`start <= 5000`). */
export const PZR_MAX_OFFSET_CEILING = 5000;

/** Maximum items returned by a single unpartitioned query (`start=5000&limit=50`). */
export const PZR_MAX_UNPARTITIONED_RESULTS = 5050;

/** Number of Czech administrative regions (kraje) used for opt-in region partitioning. */
export const PZR_REGION_COUNT = 14;

/** Maximum redirect hops allowed for Práce za Rohem HTTP requests. */
export const PZR_MAX_REDIRECT_HOPS = 3;

export function canAdvanceOffset(
	start: number,
	limit: number,
	ceiling: number,
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return (
		limit > 0 && start >= 0 && start + limit <= ceiling && extracted < maxItems && !limitReached
	);
}

export function canAdvanceRegion(
	partitionByRegion: boolean,
	regionIndex: number,
	maxRegions: number,
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return (
		partitionByRegion &&
		regionIndex >= 0 &&
		regionIndex + 1 < maxRegions &&
		extracted < maxItems &&
		!limitReached
	);
}

export function canEmitRecruiterPii(extractContacts: boolean): boolean {
	return extractContacts;
}

export function canReserveEnrichment(
	enabled: boolean,
	isCacheHit: boolean,
	limitReached: boolean,
): boolean {
	return enabled && !isCacheHit && !limitReached;
}
