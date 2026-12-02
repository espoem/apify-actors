import { Context, Effect, Layer } from 'effect';
import { nextBackoffDelay, reserveNextSlot } from './invariants.ts';

export interface FriendlyRateLimiterConfig {
	readonly minDelayMs: number;
	readonly jitterRatio: number;
	readonly maxBackoffMs: number;
	readonly sleepImpl?: (ms: number) => Promise<void>;
	readonly nowImpl?: () => number;
	readonly randomImpl?: () => number;
}

export interface FriendlyRateLimiterApi {
	readonly acquireSlot: (host: string) => Effect.Effect<number>;
	readonly recordRateLimit: (
		host: string,
		attempt: number,
		retryAfterHeader?: string | null,
	) => Effect.Effect<number>;
	readonly getStats: () => Effect.Effect<{
		readonly totalAcquisitions: number;
		readonly totalDelayMs: number;
		readonly rateLimitEvents: number;
	}>;
}

export class FriendlyRateLimiter extends Context.Service<
	FriendlyRateLimiter,
	FriendlyRateLimiterApi
>()('jobs-cz/FriendlyRateLimiter') {}

export const FRIENDLY_USER_AGENT =
	'JobsCzResearchBot/1.0 (+https://apify.com; polite-rate-limited; contact=ops@jobs-cz-actor.local)';

export function parseRetryAfterMs(
	retryAfterHeader: string | null | undefined,
	nowMs: number = Date.now(),
): number | null {
	if (!retryAfterHeader) return null;
	const trimmed = retryAfterHeader.trim();
	if (!trimmed) return null;

	if (/^\d+$/.test(trimmed)) {
		const seconds = Number.parseInt(trimmed, 10);
		return Number.isFinite(seconds) ? Math.min(seconds * 1000, 120_000) : null;
	}

	const parsedDate = Date.parse(trimmed);
	if (!Number.isNaN(parsedDate)) {
		const delta = parsedDate - nowMs;
		return delta > 0 ? Math.min(delta, 120_000) : 0;
	}

	return null;
}

export function computeBackoffMs(
	baseDelayMs: number,
	attempt: number,
	retryAfterHeader?: string | null,
	maxBackoffMs: number = 30_000,
	jitterFactor: number = 0.2,
): number {
	const headerDelay = parseRetryAfterMs(retryAfterHeader);
	if (headerDelay !== null && headerDelay > 0) {
		return Math.min(headerDelay, maxBackoffMs);
	}
	const clampedAttempt = Math.max(0, Math.min(attempt, 6));
	let exponential = baseDelayMs;
	for (let i = 0; i < clampedAttempt; i += 1) {
		exponential = nextBackoffDelay(exponential, maxBackoffMs);
	}
	const jittered = Math.round(exponential * (1 + Math.max(0, Math.min(jitterFactor, 0.5))));
	return Math.min(jittered, maxBackoffMs);
}

export function makeFriendlyRateLimiter(config: FriendlyRateLimiterConfig): FriendlyRateLimiterApi {
	const nextAvailableByHost = new Map<string, number>();
	let totalAcquisitions = 0;
	let totalDelayMs = 0;
	let rateLimitEvents = 0;

	const now = config.nowImpl ?? (() => Date.now());
	const random = config.randomImpl ?? (() => Math.random());
	const sleep =
		config.sleepImpl ??
		((ms: number) =>
			new Promise<void>((resolve) => {
				setTimeout(resolve, ms);
			}));

	return {
		acquireSlot: (host: string) =>
			Effect.promise(async () => {
				const normalizedHost = host.toLowerCase();
				const current = now();
				const nextAvailable = nextAvailableByHost.get(normalizedHost) ?? 0;
				const jitterMs = Math.round(config.minDelayMs * config.jitterRatio * random());
				const targetTime = nextAvailable > 0 ? Math.max(current, nextAvailable) : current;
				const waitMs = Math.max(0, targetTime - current);

				// Reserve next monotonic watermark synchronously before sleeping
				nextAvailableByHost.set(
					normalizedHost,
					reserveNextSlot(targetTime, current, config.minDelayMs + jitterMs),
				);
				totalAcquisitions += 1;
				totalDelayMs += waitMs;

				if (waitMs > 0) {
					await sleep(waitMs);
				}

				return waitMs;
			}),

		recordRateLimit: (host: string, attempt: number, retryAfterHeader?: string | null) =>
			Effect.sync(() => {
				const normalizedHost = host.toLowerCase();
				rateLimitEvents += 1;
				const backoffMs = computeBackoffMs(
					config.minDelayMs,
					attempt,
					retryAfterHeader,
					config.maxBackoffMs,
					config.jitterRatio * random(),
				);
				const prev = nextAvailableByHost.get(normalizedHost) ?? 0;
				nextAvailableByHost.set(normalizedHost, Math.max(prev, now() + backoffMs));
				return backoffMs;
			}),

		getStats: () =>
			Effect.sync(() => ({
				totalAcquisitions,
				totalDelayMs,
				rateLimitEvents,
			})),
	};
}

export function makeFriendlyRateLimiterLayer(
	config: FriendlyRateLimiterConfig,
): Layer.Layer<FriendlyRateLimiter> {
	return Layer.succeed(FriendlyRateLimiter, makeFriendlyRateLimiter(config));
}
