import { lookup as dnsLookup } from 'node:dns/promises';
import { Effect } from 'effect';
import { SecurityPolicyError } from './errors.ts';
import { isWithinResponseSizeLimit } from './invariants.ts';

export const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

const BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.home.arpa', '.corp', '.lan'];

const BLOCKED_EXACT_HOSTS = new Set([
	'localhost',
	'metadata.google.internal',
	'metadata',
	'169.254.169.254',
	'0.0.0.0',
	'[::1]',
	'::1',
]);

export interface HostAllowlist {
	readonly exactHosts?: readonly string[];
	readonly hostPatterns?: readonly RegExp[];
	readonly label?: string;
}

export interface UrlSecurityPolicy {
	readonly allowExternalHosts: boolean;
	readonly allowlist?: HostAllowlist;
}

export interface ResolvedAddressRecord {
	readonly address: string;
	readonly family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<readonly ResolvedAddressRecord[]>;

export interface DnsResolutionOptions {
	readonly lookupImpl?: DnsLookupFn;
}

const defaultDnsLookup: DnsLookupFn = async (hostname: string) =>
	dnsLookup(hostname, { all: true, verbatim: true });

export function isHostnameAllowed(hostname: string, allowlist?: HostAllowlist): boolean {
	if (!allowlist) return false;
	const lower = hostname.toLowerCase();
	if (allowlist.exactHosts?.some((exact) => exact.toLowerCase() === lower)) {
		return true;
	}
	if (allowlist.hostPatterns?.some((pattern) => pattern.test(lower))) {
		return true;
	}
	return false;
}

export function isPrivateOrReservedIp(host: string): boolean {
	const clean = host.replace(/^\[|\]$/g, '').toLowerCase();

	if (
		clean === '::1' ||
		clean === '::' ||
		(clean.includes(':') && (clean.startsWith('fc') || clean.startsWith('fd')))
	) {
		return true;
	}
	if (/^fe[89ab][0-9a-f]:/.test(clean) || /^ff[0-9a-f]{2}:/.test(clean)) {
		return true;
	}
	if (clean.startsWith('::ffff:')) {
		const mappedV4 = clean.replace('::ffff:', '');
		if (mappedV4.includes('.')) return isPrivateOrReservedIp(mappedV4);
		return true;
	}

	const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
	if (!ipv4Match) return false;

	const octets = ipv4Match.slice(1).map((part) => Number.parseInt(part, 10));
	if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;

	const [a, b] = octets;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a >= 224) return true;

	return false;
}

export function assertSafeTargetUrlEffect(
	rawUrl: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): Effect.Effect<URL, SecurityPolicyError> {
	return Effect.gen(function* () {
		let parsed: URL;
		try {
			parsed = new URL(rawUrl);
		} catch {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: 'Malformed URL syntax.',
					category: 'invalid-url',
				}),
			);
		}

		if (parsed.protocol !== 'https:') {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Blocked non-HTTPS protocol "${parsed.protocol}". Only https: targets are permitted.`,
					category: 'protocol',
				}),
			);
		}

		if (parsed.username || parsed.password) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: 'URLs with embedded credentials are prohibited.',
					category: 'invalid-url',
				}),
			);
		}

		const hostname = parsed.hostname.toLowerCase();

		if (
			BLOCKED_EXACT_HOSTS.has(hostname) ||
			BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
		) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Blocked internal or reserved hostname "${hostname}".`,
					category: 'private-ip',
				}),
			);
		}

		if (isPrivateOrReservedIp(hostname)) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Blocked loopback, link-local, or private IP address "${hostname}".`,
					category: 'private-ip',
				}),
			);
		}

		if (!policy.allowExternalHosts && !isHostnameAllowed(hostname, policy.allowlist)) {
			const scopeLabel = policy.allowlist?.label
				? `the ${policy.allowlist.label} allowlist`
				: 'the configured host allowlist';
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Host "${hostname}" is outside ${scopeLabel}.`,
					category: 'host-allowlist',
				}),
			);
		}

		return parsed;
	});
}

export function assertSafeTargetUrl(
	rawUrl: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): URL {
	return Effect.runSync(assertSafeTargetUrlEffect(rawUrl, policy));
}

export function assertSafeRedirectTargetEffect(
	currentUrl: string,
	locationHeader: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): Effect.Effect<URL, SecurityPolicyError> {
	return Effect.gen(function* () {
		const trimmedLocation = locationHeader.trim();
		if (!trimmedLocation) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: currentUrl,
					reason: 'Redirect Location header is empty.',
					category: 'invalid-url',
				}),
			);
		}

		let resolved: URL;
		try {
			resolved = new URL(trimmedLocation, currentUrl);
		} catch {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: trimmedLocation,
					reason: `Malformed redirect target "${trimmedLocation}".`,
					category: 'invalid-url',
				}),
			);
		}

		return yield* assertSafeTargetUrlEffect(resolved.toString(), policy);
	});
}

export function assertSafeRedirectTarget(
	currentUrl: string,
	locationHeader: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): URL {
	return Effect.runSync(assertSafeRedirectTargetEffect(currentUrl, locationHeader, policy));
}

export function assertSafeResolvedAddressEffect(
	rawUrl: string,
	options: DnsResolutionOptions = {},
): Effect.Effect<readonly string[], SecurityPolicyError> {
	return Effect.gen(function* () {
		let parsed: URL;
		try {
			parsed = new URL(rawUrl);
		} catch {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: 'Malformed URL syntax.',
					category: 'invalid-url',
				}),
			);
		}

		const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
		if (isPrivateOrReservedIp(hostname)) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Blocked loopback, link-local, or private IP address "${hostname}".`,
					category: 'private-ip',
				}),
			);
		}

		const lookup = options.lookupImpl ?? defaultDnsLookup;
		const records = yield* Effect.tryPromise({
			try: () => lookup(hostname),
			catch: (cause) =>
				new SecurityPolicyError({
					url: rawUrl,
					reason: `DNS lookup failed for "${hostname}": ${cause instanceof Error ? cause.message : String(cause)}`,
					category: 'dns-resolution',
				}),
		});

		if (records.length === 0) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `DNS lookup returned no addresses for "${hostname}".`,
					category: 'dns-resolution',
				}),
			);
		}

		const addresses: string[] = [];
		for (const record of records) {
			if (isPrivateOrReservedIp(record.address)) {
				return yield* Effect.fail(
					new SecurityPolicyError({
						url: rawUrl,
						reason: `DNS resolution for "${hostname}" yielded private or reserved IP "${record.address}".`,
						category: 'private-ip',
					}),
				);
			}
			addresses.push(record.address);
		}

		return addresses;
	});
}

export function assertSafeResolvedAddress(
	rawUrl: string,
	options: DnsResolutionOptions = {},
): Promise<readonly string[]> {
	return Effect.runPromise(assertSafeResolvedAddressEffect(rawUrl, options));
}

export function readResponseTextWithLimitEffect(
	response: Response,
	maxBytes: number = DEFAULT_MAX_RESPONSE_BYTES,
	url: string = response.url || 'unknown',
): Effect.Effect<string, SecurityPolicyError> {
	return Effect.gen(function* () {
		const contentLengthRaw = response.headers.get('content-length');
		if (contentLengthRaw !== null) {
			const declaredBytes = Number.parseInt(contentLengthRaw, 10);
			if (Number.isFinite(declaredBytes) && !isWithinResponseSizeLimit(declaredBytes, maxBytes)) {
				if (response.body) {
					yield* Effect.promise(() => response.body!.cancel().catch(() => undefined));
				}
				return yield* Effect.fail(
					new SecurityPolicyError({
						url,
						reason: `Response Content-Length (${declaredBytes} bytes) exceeds ${maxBytes}-byte safety cap.`,
						category: 'response-size',
					}),
				);
			}
		}

		if (!response.body) {
			const text = yield* Effect.tryPromise({
				try: () => response.text(),
				catch: (cause) =>
					new SecurityPolicyError({
						url,
						reason: `Failed to read response body: ${cause instanceof Error ? cause.message : String(cause)}`,
						category: 'response-size',
					}),
			});
			const byteLength = Buffer.byteLength(text, 'utf8');
			if (!isWithinResponseSizeLimit(byteLength, maxBytes)) {
				return yield* Effect.fail(
					new SecurityPolicyError({
						url,
						reason: `Response payload (${byteLength} bytes) exceeds ${maxBytes}-byte safety cap.`,
						category: 'response-size',
					}),
				);
			}
			return text;
		}

		const reader = response.body.getReader();
		const decoder = new TextDecoder('utf-8');
		let totalBytes = 0;
		let result = '';

		try {
			while (true) {
				const chunk = yield* Effect.tryPromise({
					try: () => reader.read(),
					catch: (cause) =>
						new SecurityPolicyError({
							url,
							reason: `Failed while reading response stream: ${cause instanceof Error ? cause.message : String(cause)}`,
							category: 'response-size',
						}),
				});
				if (chunk.done) break;
				totalBytes += chunk.value.byteLength;
				if (!isWithinResponseSizeLimit(totalBytes, maxBytes)) {
					yield* Effect.promise(() => reader.cancel().catch(() => undefined));
					return yield* Effect.fail(
						new SecurityPolicyError({
							url,
							reason: `Response payload exceeded ${maxBytes}-byte safety cap.`,
							category: 'response-size',
						}),
					);
				}
				result += decoder.decode(chunk.value, { stream: true });
			}
			result += decoder.decode();
			return result;
		} finally {
			reader.releaseLock();
		}
	});
}

export function readResponseTextWithLimit(
	response: Response,
	maxBytes: number = DEFAULT_MAX_RESPONSE_BYTES,
	url: string = response.url || 'unknown',
): Promise<string> {
	return Effect.runPromise(readResponseTextWithLimitEffect(response, maxBytes, url));
}

export function sanitizeExternalUrl(rawUrl: string | null | undefined): string | null {
	if (!rawUrl) return null;
	const trimmed = rawUrl.trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
		return parsed.toString();
	} catch {
		return null;
	}
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236 / OWASP CSV injection)
 * before quoting CSV cells.
 */
export function neutralizeCsvFormula(value: string): string {
	if (/^[=+\-@\t\r]/.test(value)) {
		return `'${value}`;
	}
	return value;
}

export function escapeCsvCell(value: unknown): string {
	if (value === null || value === undefined) return '';
	let raw: string;
	if (Array.isArray(value)) {
		raw = value
			.map((item) =>
				typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
					? String(item)
					: JSON.stringify(item),
			)
			.join('; ');
	} else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		raw = String(value);
	} else {
		raw = JSON.stringify(value);
	}
	const safe = neutralizeCsvFormula(raw.replace(/\r?\n/g, ' '));
	if (/[",]/.test(safe)) {
		return `"${safe.replace(/"/g, '""')}"`;
	}
	return safe;
}

export function recordsToCsv<T extends object>(
	records: readonly T[],
	columns: readonly (keyof T)[],
): string {
	const header = columns.map((col) => String(col)).join(',');
	const rows = records.map((record) => columns.map((col) => escapeCsvCell(record[col])).join(','));
	return [header, ...rows].join('\n');
}
