// Pure finite-state transition guards shared directly by production scraper modules
// AND formally model-checked by TLA+ specs (`bun run verify:tla`).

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

export function nextBackoffDelay(currentDelay: number, maxBackoff: number): number {
	const doubled = currentDelay * 2;
	return doubled > maxBackoff ? maxBackoff : doubled;
}

export function reserveNextSlot(nextAvailable: number, now: number, minDelay: number): number {
	const base = nextAvailable > now ? nextAvailable : now;
	return base + minDelay;
}

export function isWithinResponseSizeLimit(totalBytes: number, maxBytes: number): boolean {
	return totalBytes <= maxBytes;
}
