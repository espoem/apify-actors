import { Effect } from 'effect';
import type { NormalizedJobRecord } from './contracts.ts';
import { SecurityPolicyError } from './errors.ts';

const PRIMARY_JOBSCZ_HOSTS = new Set(['jobs.cz', 'www.jobs.cz', 'beta.jobs.cz']);

const JOBSCZ_SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.jobs\.cz$/;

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

export interface UrlSecurityPolicy {
	readonly allowExternalHosts: boolean;
}

function isAllowedJobsCzHostname(hostname: string): boolean {
	const lower = hostname.toLowerCase();
	return PRIMARY_JOBSCZ_HOSTS.has(lower) || JOBSCZ_SUBDOMAIN_RE.test(lower);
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
	if (clean.startsWith('fe80:') || clean.startsWith('::ffff:')) {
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

		if (!policy.allowExternalHosts && !isAllowedJobsCzHostname(hostname)) {
			return yield* Effect.fail(
				new SecurityPolicyError({
					url: rawUrl,
					reason: `Host "${hostname}" is outside the primary Jobs.cz allowlist.`,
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

export function isJobsCzHost(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl);
		return parsed.protocol === 'https:' && isAllowedJobsCzHostname(parsed.hostname);
	} catch {
		return false;
	}
}

export function isJobsCzBrandedSubdomain(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl);
		const hostname = parsed.hostname.toLowerCase();
		return (
			parsed.protocol === 'https:' &&
			JOBSCZ_SUBDOMAIN_RE.test(hostname) &&
			!PRIMARY_JOBSCZ_HOSTS.has(hostname)
		);
	} catch {
		return false;
	}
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

const CSV_COLUMNS: readonly (keyof NormalizedJobRecord)[] = [
	'jobId',
	'title',
	'company',
	'location',
	'workMode',
	'languageMutation',
	'sourceTemplate',
	'salaryMin',
	'salaryMax',
	'salaryCurrency',
	'salaryPeriod',
	'employmentTypes',
	'requiredLanguages',
	'benefits',
	'contactName',
	'contactEmails',
	'contactPhones',
	'publishedAt',
	'updatedAt',
	'url',
	'applyUrl',
];

export function recordsToCsv(records: readonly NormalizedJobRecord[]): string {
	const header = CSV_COLUMNS.join(',');
	const rows = records.map((record) =>
		CSV_COLUMNS.map((col) => escapeCsvCell(record[col])).join(','),
	);
	return [header, ...rows].join('\n');
}
