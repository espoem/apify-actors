import type { Layer } from 'effect';
import {
	FriendlyRateLimiter,
	MAX_RETRY_AFTER_MS,
	computeBackoffMs,
	makeFriendlyRateLimiter as coreMakeFriendlyRateLimiter,
	makeFriendlyRateLimiterLayer as coreMakeFriendlyRateLimiterLayer,
	parseRetryAfterMs,
	type FriendlyRateLimiterApi,
	type FriendlyRateLimiterConfig,
} from '@espoem/scraper-core/rateLimiter';

export {
	FriendlyRateLimiter,
	MAX_RETRY_AFTER_MS,
	computeBackoffMs,
	parseRetryAfterMs,
	type FriendlyRateLimiterApi,
	type FriendlyRateLimiterConfig,
};

export const FRIENDLY_USER_AGENT =
	'JobsCzResearchBot/1.0 (+https://apify.com; polite-rate-limited; contact=ops@jobs-cz-actor.local)';

export function makeFriendlyRateLimiter(config: FriendlyRateLimiterConfig): FriendlyRateLimiterApi {
	return coreMakeFriendlyRateLimiter({
		...config,
		userAgent: config.userAgent ?? FRIENDLY_USER_AGENT,
	});
}

export function makeFriendlyRateLimiterLayer(
	config: FriendlyRateLimiterConfig,
): Layer.Layer<FriendlyRateLimiter> {
	return coreMakeFriendlyRateLimiterLayer({
		...config,
		userAgent: config.userAgent ?? FRIENDLY_USER_AGENT,
	});
}
