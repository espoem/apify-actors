// Pure finite-state transition guards shared directly by production scraper modules
// AND formally model-checked by TLA+ specs in ./specs/*.tla.ts (`bun run verify:tla`).

export const MAX_SCRIPT_REDIRECTS = 2;
export const MAX_WIDGET_CACHE_ENTRIES = 100;

export function canFollowRedirectHop(hop: number, maxRedirects: number): boolean {
	return hop < maxRedirects;
}

export function canEnqueueNextPage(
	currentPage: number,
	maxPages: number,
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return currentPage < maxPages && extracted < maxItems && !limitReached;
}

export function canAcceptRecord(
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return extracted < maxItems && !limitReached;
}

export function canReserveCharge(reservedEvents: number, count: number, maxCap: number): boolean {
	return reservedEvents + count <= maxCap;
}

export function canCommitChargedRecord(
	chargedCount: number,
	eventChargeLimitReached: boolean,
): boolean {
	return !(eventChargeLimitReached && chargedCount === 0);
}

export function canTriggerLanguageFallback(
	allowFallback: boolean,
	extracted: number,
	maxItems: number,
	limitReached: boolean,
): boolean {
	return allowFallback && extracted < maxItems && !limitReached;
}

export function nextBackoffDelay(currentDelay: number, maxBackoff: number): number {
	const doubled = currentDelay * 2;
	return doubled > maxBackoff ? maxBackoff : doubled;
}

export function reserveNextSlot(nextAvailable: number, now: number, minDelay: number): number {
	const base = nextAvailable > now ? nextAvailable : now;
	return base + minDelay;
}
