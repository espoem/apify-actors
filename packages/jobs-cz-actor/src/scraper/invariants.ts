// Pure finite-state transition guards shared directly by production scraper modules
// AND formally model-checked by TLA+ specs in ./specs/*.tla.ts (`bun run verify:tla`).

export {
	canAcceptRecord,
	canCommitChargedRecord,
	canEnqueueNextPage,
	canFollowRedirectHop,
	canReserveCharge,
	isWithinResponseSizeLimit,
	nextBackoffDelay,
	reserveNextSlot,
} from '@espoem/scraper-core/invariants';

export const MAX_SCRIPT_REDIRECTS = 2;
export const MAX_WIDGET_CACHE_ENTRIES = 100;

export function canTriggerLanguageFallback(
	allowFallback: boolean,
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return allowFallback && extracted < maxItems && !limitReached;
}
