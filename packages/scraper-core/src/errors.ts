import { Data } from 'effect';

export class InputValidationError extends Data.TaggedError('InputValidationError')<{
	readonly message: string;
	readonly issues: readonly string[];
}> {}

export class SecurityPolicyError extends Data.TaggedError('SecurityPolicyError')<{
	readonly url: string;
	readonly reason: string;
	readonly category:
		| 'protocol'
		| 'host-allowlist'
		| 'private-ip'
		| 'dns-resolution'
		| 'invalid-url'
		| 'response-size';
}> {}

export class RateLimitError extends Data.TaggedError('RateLimitError')<{
	readonly host: string;
	readonly retryAfterMs: number;
	readonly statusCode: number;
}> {}

export class ExtractionError extends Data.TaggedError('ExtractionError')<{
	readonly url: string;
	readonly reason: string;
}> {}

export class ChargeLimitReachedError extends Data.TaggedError('ChargeLimitReachedError')<{
	readonly eventName: string;
	readonly totalChargedEvents: number;
}> {}

export class CrawlExecutionError extends Data.TaggedError('CrawlExecutionError')<{
	readonly message: string;
	readonly cause?: unknown;
}> {}

export type ScraperDomainError =
	| InputValidationError
	| SecurityPolicyError
	| RateLimitError
	| ExtractionError
	| ChargeLimitReachedError
	| CrawlExecutionError;
