import { Effect } from 'effect';
import {
	DEFAULT_MAX_RESPONSE_BYTES,
	assertSafeRedirectTargetEffect as coreAssertSafeRedirectTargetEffect,
	assertSafeResolvedAddress,
	assertSafeResolvedAddressEffect,
	assertSafeTargetUrlEffect as coreAssertSafeTargetUrlEffect,
	escapeCsvCell,
	isHostnameAllowed,
	isPrivateOrReservedIp,
	neutralizeCsvFormula,
	readResponseTextWithLimit,
	readResponseTextWithLimitEffect,
	recordsToCsv as coreRecordsToCsv,
	sanitizeExternalUrl,
	type DnsLookupFn,
	type DnsResolutionOptions,
	type HostAllowlist,
	type ResolvedAddressRecord,
	type UrlSecurityPolicy,
} from '@espoem/scraper-core/security';
import type { NormalizedJobRecord } from './contracts.ts';
import type { SecurityPolicyError } from './errors.ts';

const PRIMARY_JOBSCZ_HOSTS = new Set(['jobs.cz', 'www.jobs.cz', 'beta.jobs.cz']);

const JOBSCZ_SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.jobs\.cz$/;

export const JOBSCZ_HOST_ALLOWLIST: HostAllowlist = {
	exactHosts: ['jobs.cz', 'www.jobs.cz', 'beta.jobs.cz'],
	hostPatterns: [JOBSCZ_SUBDOMAIN_RE],
	label: 'primary Jobs.cz',
};

function withJobsCzAllowlist(policy: UrlSecurityPolicy): UrlSecurityPolicy {
	return {
		...policy,
		allowlist: policy.allowlist ?? JOBSCZ_HOST_ALLOWLIST,
	};
}

export {
	DEFAULT_MAX_RESPONSE_BYTES,
	assertSafeResolvedAddress,
	assertSafeResolvedAddressEffect,
	escapeCsvCell,
	isPrivateOrReservedIp,
	neutralizeCsvFormula,
	readResponseTextWithLimit,
	readResponseTextWithLimitEffect,
	sanitizeExternalUrl,
	type DnsLookupFn,
	type DnsResolutionOptions,
	type HostAllowlist,
	type ResolvedAddressRecord,
	type UrlSecurityPolicy,
};

export function assertSafeTargetUrlEffect(
	rawUrl: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): Effect.Effect<URL, SecurityPolicyError> {
	return coreAssertSafeTargetUrlEffect(rawUrl, withJobsCzAllowlist(policy));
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
	return coreAssertSafeRedirectTargetEffect(
		currentUrl,
		locationHeader,
		withJobsCzAllowlist(policy),
	);
}

export function assertSafeRedirectTarget(
	currentUrl: string,
	locationHeader: string,
	policy: UrlSecurityPolicy = { allowExternalHosts: false },
): URL {
	return Effect.runSync(assertSafeRedirectTargetEffect(currentUrl, locationHeader, policy));
}

export function isJobsCzHost(rawUrl: string): boolean {
	try {
		const parsed = new URL(rawUrl);
		return (
			parsed.protocol === 'https:' && isHostnameAllowed(parsed.hostname, JOBSCZ_HOST_ALLOWLIST)
		);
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
	return coreRecordsToCsv(records, CSV_COLUMNS);
}
