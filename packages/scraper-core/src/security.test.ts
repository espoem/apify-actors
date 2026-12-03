import { Effect } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { SecurityPolicyError } from './errors.ts';
import {
	DEFAULT_MAX_RESPONSE_BYTES,
	assertSafeRedirectTargetEffect,
	assertSafeResolvedAddress,
	assertSafeResolvedAddressEffect,
	assertSafeTargetUrl,
	assertSafeTargetUrlEffect,
	escapeCsvCell,
	isPrivateOrReservedIp,
	neutralizeCsvFormula,
	readResponseTextWithLimit,
	readResponseTextWithLimitEffect,
	recordsToCsv,
	sanitizeExternalUrl,
	type DnsLookupFn,
	type HostAllowlist,
} from './security.ts';

const TEST_ALLOWLIST: HostAllowlist = {
	exactHosts: ['api.example.cz', 'www.example.cz'],
	hostPatterns: [/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.example\.cz$/],
	label: 'Example.cz',
};

const publicDnsLookup: DnsLookupFn = async () => [
	{ address: '93.184.216.34', family: 4 },
	{ address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
];

const rebindingDnsLookup: DnsLookupFn = async () => [
	{ address: '93.184.216.34', family: 4 },
	{ address: '169.254.169.254', family: 4 },
];

const emptyDnsLookup: DnsLookupFn = async () => [];

const failingDnsLookup: DnsLookupFn = async () => {
	throw new Error('ENOTFOUND');
};

describe('scraper-core security', () => {
	describe('isPrivateOrReservedIp', () => {
		it('identifies private, loopback, link-local, CGNAT, and IPv6 reserved addresses', () => {
			expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
			expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
			expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
			expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
			expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
			expect(isPrivateOrReservedIp('100.64.0.1')).toBe(true);
			expect(isPrivateOrReservedIp('224.0.0.1')).toBe(true);
			expect(isPrivateOrReservedIp('0.0.0.0')).toBe(true);
			expect(isPrivateOrReservedIp('::1')).toBe(true);
			expect(isPrivateOrReservedIp('[::1]')).toBe(true);
			expect(isPrivateOrReservedIp('fd12:3456:789a::1')).toBe(true);
			expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
			expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
			expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true);
		});

		it('allows public IPv4 and IPv6 addresses', () => {
			expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
			expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false);
			expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
		});
	});

	describe('assertSafeTargetUrlEffect', () => {
		it('permits HTTPS URLs matching the configured host allowlist', () => {
			const exact = assertSafeTargetUrl('https://api.example.cz/v1/jobs', {
				allowExternalHosts: false,
				allowlist: TEST_ALLOWLIST,
			});
			expect(exact.hostname).toBe('api.example.cz');

			const subdomain = assertSafeTargetUrl('https://portal.example.cz/detail/1', {
				allowExternalHosts: false,
				allowlist: TEST_ALLOWLIST,
			});
			expect(subdomain.hostname).toBe('portal.example.cz');
		});

		it('rejects unallowlisted hosts, non-HTTPS, credentials, and private IPs', () => {
			const cases = [
				{
					url: 'http://api.example.cz/v1/jobs',
					category: 'protocol',
				},
				{
					url: 'https://user:pass@api.example.cz/v1/jobs',
					category: 'invalid-url',
				},
				{
					url: 'https://169.254.169.254/latest/meta-data/',
					category: 'private-ip',
				},
				{
					url: 'https://service.internal/jobs',
					category: 'private-ip',
				},
				{
					url: 'https://evil.example.org/jobs',
					category: 'host-allowlist',
				},
				{
					url: 'not-a-valid-url',
					category: 'invalid-url',
				},
			] as const;

			for (const testCase of cases) {
				const result = Effect.runSync(
					Effect.result(
						assertSafeTargetUrlEffect(testCase.url, {
							allowExternalHosts: false,
							allowlist: TEST_ALLOWLIST,
						}),
					),
				);
				expect(result._tag).toBe('Failure');
				if (result._tag === 'Failure') {
					expect(result.failure).toBeInstanceOf(SecurityPolicyError);
					expect(result.failure.category).toBe(testCase.category);
				}
			}
		});

		it('allows public external hosts only when allowExternalHosts is true', () => {
			const parsed = assertSafeTargetUrl('https://careers.company.org/jobs/42', {
				allowExternalHosts: true,
			});
			expect(parsed.hostname).toBe('careers.company.org');
		});
	});

	describe('assertSafeRedirectTargetEffect', () => {
		it('resolves relative redirects safely within the allowlist', () => {
			const resolved = Effect.runSync(
				assertSafeRedirectTargetEffect('https://api.example.cz/v1/jobs', '/v2/jobs?page=2', {
					allowExternalHosts: false,
					allowlist: TEST_ALLOWLIST,
				}),
			);
			expect(resolved.toString()).toBe('https://api.example.cz/v2/jobs?page=2');
		});

		it('rejects unallowlisted cross-host redirects and protocol downgrades', () => {
			const unallowlisted = Effect.runSync(
				Effect.result(
					assertSafeRedirectTargetEffect(
						'https://api.example.cz/v1/jobs',
						'https://evil.attacker.org/steal',
						{
							allowExternalHosts: false,
							allowlist: TEST_ALLOWLIST,
						},
					),
				),
			);
			expect(unallowlisted._tag).toBe('Failure');
			if (unallowlisted._tag === 'Failure') {
				expect(unallowlisted.failure.category).toBe('host-allowlist');
			}

			const downgrade = Effect.runSync(
				Effect.result(
					assertSafeRedirectTargetEffect(
						'https://api.example.cz/v1/jobs',
						'http://api.example.cz/v1/jobs',
						{
							allowExternalHosts: false,
							allowlist: TEST_ALLOWLIST,
						},
					),
				),
			);
			expect(downgrade._tag).toBe('Failure');
			if (downgrade._tag === 'Failure') {
				expect(downgrade.failure.category).toBe('protocol');
			}

			const emptyLoc = Effect.runSync(
				Effect.result(
					assertSafeRedirectTargetEffect('https://api.example.cz/v1/jobs', '   ', {
						allowExternalHosts: false,
						allowlist: TEST_ALLOWLIST,
					}),
				),
			);
			expect(emptyLoc._tag).toBe('Failure');
			if (emptyLoc._tag === 'Failure') {
				expect(emptyLoc.failure.category).toBe('invalid-url');
			}
		});
	});

	describe('assertSafeResolvedAddress (DNS rebinding guard)', () => {
		it('accepts hostnames resolving exclusively to public IPs', async () => {
			const addresses = await assertSafeResolvedAddress('https://api.example.cz/jobs', {
				lookupImpl: publicDnsLookup,
			});
			expect(addresses).toEqual(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']);
		});

		it('rejects DNS rebinding when any resolved address is private or reserved', async () => {
			const result = await Effect.runPromise(
				Effect.result(
					assertSafeResolvedAddressEffect('https://rebind.example.cz/jobs', {
						lookupImpl: rebindingDnsLookup,
					}),
				),
			);
			expect(result._tag).toBe('Failure');
			if (result._tag === 'Failure') {
				expect(result.failure).toBeInstanceOf(SecurityPolicyError);
				expect(result.failure.category).toBe('private-ip');
			}
		});

		it('rejects empty DNS answers and DNS resolver errors with dns-resolution category', async () => {
			const emptyResult = await Effect.runPromise(
				Effect.result(
					assertSafeResolvedAddressEffect('https://nxdomain.example.cz/jobs', {
						lookupImpl: emptyDnsLookup,
					}),
				),
			);
			expect(emptyResult._tag).toBe('Failure');
			if (emptyResult._tag === 'Failure') {
				expect(emptyResult.failure.category).toBe('dns-resolution');
			}

			const errResult = await Effect.runPromise(
				Effect.result(
					assertSafeResolvedAddressEffect('https://broken.example.cz/jobs', {
						lookupImpl: failingDnsLookup,
					}),
				),
			);
			expect(errResult._tag).toBe('Failure');
			if (errResult._tag === 'Failure') {
				expect(errResult.failure.category).toBe('dns-resolution');
			}
		});
	});

	describe('readResponseTextWithLimit (2 MB payload cap)', () => {
		it('reads payloads within the size limit', async () => {
			expect(DEFAULT_MAX_RESPONSE_BYTES).toBe(2 * 1024 * 1024);
			const response = new Response('{"ok":true}', {
				headers: { 'content-type': 'application/json' },
			});
			const text = await readResponseTextWithLimit(response, 1024, 'https://api.example.cz/v1');
			expect(text).toBe('{"ok":true}');
		});

		it('rejects responses whose Content-Length exceeds the limit', async () => {
			const response = new Response('short', {
				headers: { 'content-length': String(DEFAULT_MAX_RESPONSE_BYTES + 1) },
			});
			const result = await Effect.runPromise(
				Effect.result(
					readResponseTextWithLimitEffect(
						response,
						DEFAULT_MAX_RESPONSE_BYTES,
						'https://api.example.cz/huge',
					),
				),
			);
			expect(result._tag).toBe('Failure');
			if (result._tag === 'Failure') {
				expect(result.failure).toBeInstanceOf(SecurityPolicyError);
				expect(result.failure.category).toBe('response-size');
			}
		});

		it('rejects streaming responses exceeding the limit without Content-Length', async () => {
			const encoder = new TextEncoder();
			const chunk = encoder.encode('a'.repeat(600));
			let chunksSent = 0;
			const stream = new ReadableStream<Uint8Array>({
				pull(controller) {
					if (chunksSent < 3) {
						chunksSent += 1;
						controller.enqueue(chunk);
					} else {
						controller.close();
					}
				},
			});
			const response = new Response(stream);
			const result = await Effect.runPromise(
				Effect.result(
					readResponseTextWithLimitEffect(response, 1024, 'https://api.example.cz/stream'),
				),
			);
			expect(result._tag).toBe('Failure');
			if (result._tag === 'Failure') {
				expect(result.failure).toBeInstanceOf(SecurityPolicyError);
				expect(result.failure.category).toBe('response-size');
			}
		});
	});

	describe('CSV neutralization and URL sanitization', () => {
		it('neutralizes spreadsheet formula prefixes and serializes generic records to CSV', () => {
			expect(neutralizeCsvFormula('=HYPERLINK("https://evil.test")')).toBe(
				'\'=HYPERLINK("https://evil.test")',
			);
			expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
			expect(neutralizeCsvFormula('-2+3')).toBe("'-2+3");
			expect(neutralizeCsvFormula('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
			expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe('"\'=CMD|""/C calc""!A0"');

			const csv = recordsToCsv(
				[
					{ id: '1', title: '=1+1', tags: ['ts', 'remote'] },
					{ id: '2', title: 'Engineer, Senior', tags: [] },
				],
				['id', 'title', 'tags'],
			);
			expect(csv).toBe('id,title,tags\n1,\'=1+1,ts; remote\n2,"Engineer, Senior",');
		});

		it('sanitizes external URLs to allow only http/https', () => {
			expect(sanitizeExternalUrl('https://company.example.org/apply')).toBe(
				'https://company.example.org/apply',
			);
			const jsSchemeUrl = ['javascript', 'alert(1)'].join(':');
			expect(sanitizeExternalUrl(jsSchemeUrl)).toBeNull();
			expect(sanitizeExternalUrl('data:text/html,<h1>x</h1>')).toBeNull();
			expect(sanitizeExternalUrl('')).toBeNull();
			expect(sanitizeExternalUrl(null)).toBeNull();
		});
	});
});
