import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load as loadHtml } from 'cheerio';
import { describe, expect, it } from 'vite-plus/test';
import {
	DISTRICT_BY_CODE,
	districtOfList,
	extractProviderFromHtml,
	hasValidIcoChecksum,
	validateProviderRecord,
	websiteOf,
} from './extract.ts';
import {
	NRPZS_MAX_RESPONSE_BYTES,
	NRPZS_PPE_EVENTS,
	redactCredentials,
	scrapeNrpzs,
} from './index.ts';

const FIXTURES_DIR = resolve(import.meta.dirname, '../fixtures');

function readFixture(name: string): string {
	return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

describe('@espoem/nrpzs-scraper (offline fixtures + SSRF + PPE)', () => {
	it('verifies Czech IČO modulo-11 checksums', () => {
		expect(hasValidIcoChecksum('49622668')).toBe(true);
		expect(hasValidIcoChecksum('25596641')).toBe(true);
		expect(hasValidIcoChecksum('49622669')).toBe(false);
		expect(hasValidIcoChecksum('1234567')).toBe(false);
		expect(hasValidIcoChecksum('abcdefgh')).toBe(false);
	});

	it('extracts district context from a per-district NRPZS list capture and covers 77 districts', () => {
		expect(DISTRICT_BY_CODE.size).toBe(77);
		const $ = loadHtml(readFixture('nrpzs-list-okres-brno-mesto.html'));
		expect(districtOfList($)).toEqual({
			district: 'Brno-město',
			region: 'Jihomoravský kraj',
		});

		const $unfiltered = loadHtml(readFixture('nrpzs-list.html'));
		expect(districtOfList($unfiltered)).toBeUndefined();
	});

	it('normalizes provider website URLs safely', () => {
		expect(websiteOf('//www.example.cz/ordinace', 'https://nrpzs.uzis.cz/detail-1')).toBe(
			'https://www.example.cz/ordinace',
		);
		expect(websiteOf('www.example.cz', 'https://nrpzs.uzis.cz/detail-1')).toBe(
			'http://www.example.cz',
		);
		expect(websiteOf('ordinace.html', 'https://nrpzs.uzis.cz/detail-1')).toBe('ordinace.html');
	});

	it('extracts and validates live NRPZS detail captures with extractContacts opt-in', () => {
		const html = readFixture('nrpzs-detail-130941-ordinace-d-s-r-o.html');
		const context = { district: 'Brno-město', region: 'Jihomoravský kraj' };

		const withoutContacts = extractProviderFromHtml(
			html,
			context,
			'https://nrpzs.uzis.cz/detail-130941-ordinace-d-s-r-o.html',
			{ extractContacts: false },
		);
		expect(withoutContacts.valid).toBe(true);
		if (withoutContacts.valid) {
			expect(withoutContacts.record.address.district).toBe('Brno-město');
			expect(withoutContacts.record.address.country_code).toBe('CZ');
			expect(withoutContacts.record.contacts).toBeUndefined();
		}

		const withContacts = extractProviderFromHtml(
			html,
			context,
			'https://nrpzs.uzis.cz/detail-130941-ordinace-d-s-r-o.html',
			{ extractContacts: true },
		);
		expect(withContacts.valid).toBe(true);
	});

	it('rejects hostile/invalid provider candidates', () => {
		const bad = validateProviderRecord({
			ico: '00000002',
			place_of_care_id: 'bad id!',
			name: '   ',
			provider_type: 'Ambulance',
			specialties: [],
			address: {
				region: 'Jihomoravský kraj',
				district: 'Brno-město',
				municipality: 'Brno',
				postal_code: '6020',
				country_code: 'DE',
			},
		});
		expect(bad.valid).toBe(false);
		if (!bad.valid) {
			const paths = bad.issues.map((i) => i.path);
			expect(paths).toContain('/ico');
			expect(paths).toContain('/place_of_care_id');
			expect(paths).toContain('/specialties');
			expect(paths).toContain('/address/postal_code');
		}
	});

	it('blocks SSRF against non-allowlisted hosts and private IPs before transport runs', async () => {
		let transportCalled = false;
		const transport = {
			get: async () => {
				transportCalled = true;
				return { status: 200, body: '' };
			},
		};

		await expect(
			scrapeNrpzs({ startUrl: 'https://evil.example.com/poskytovatele/' }, { transport }),
		).rejects.toThrow();
		expect(transportCalled).toBe(false);

		await expect(
			scrapeNrpzs(
				{ startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642' },
				{
					transport,
					dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
				},
			),
		).rejects.toThrow();
		expect(transportCalled).toBe(false);
	});

	it('scrapes end-to-end with pluggable transport, sink, and zero-cost NoopChargeMeter', async () => {
		const detailHtml = readFixture('nrpzs-detail-130941-ordinace-d-s-r-o.html');
		const listHtml = `<!doctype html><html><body>
			<select name="okres"><option value="CZ0642" selected>Brno-město</option></select>
			<a class="button" href="/detail-130941-ordinace-d-s-r-o.html">Zobrazit detail</a>
		</body></html>`;

		const sinkRecords: string[] = [];
		const chargedEvents: string[] = [];

		const result = await scrapeNrpzs(
			{
				startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642',
				maxRecords: 5,
				minDelayMs: 0,
				extractContacts: false,
				enablePayPerEvent: true,
			},
			{
				dnsLookup: async () => [{ address: '195.113.187.10', family: 4 }],
				rateLimiter: { acquire: async () => {} },
				transport: {
					get: async (url) => ({
						status: 200,
						body: url.pathname.includes('detail-') ? detailHtml : listHtml,
					}),
				},
				sink: async (record) => {
					sinkRecords.push(record.place_of_care_id);
				},
				charge: async (eventName, count) => {
					chargedEvents.push(eventName);
					return { chargedCount: count, eventChargeLimitReached: false };
				},
			},
		);

		expect(result.records).toHaveLength(0);
		expect(result.telemetry.recordsExtracted).toBe(1);
		expect(sinkRecords).toHaveLength(1);
		expect(chargedEvents).toEqual([NRPZS_PPE_EVENTS.actorStart, NRPZS_PPE_EVENTS.providerRecord]);
		expect(result.telemetry.recordsRejected).toBe(0);
	});

	it('blocks IPv6 loopback/ULA/link-local SSRF and unsafe 3xx redirect targets', async () => {
		const noopTransport = { get: async () => ({ status: 200, body: '' }) };
		for (const ip of ['::1', 'fc00::1', 'fe80::1', '10.0.0.1']) {
			await expect(
				scrapeNrpzs(
					{ startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642' },
					{
						transport: noopTransport,
						dnsLookup: async () => [{ address: ip, family: ip.includes(':') ? 6 : 4 }],
					},
				),
			).rejects.toThrow();
		}

		await expect(
			scrapeNrpzs(
				{ startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642', minDelayMs: 0 },
				{
					dnsLookup: async () => [{ address: '195.113.187.10', family: 4 }],
					rateLimiter: { acquire: async () => {} },
					transport: {
						get: async () => ({
							status: 302,
							body: '',
							headers: { location: 'https://evil.example.com/steal' },
						}),
					},
				},
			),
		).rejects.toThrow();
	});

	it('enforces 2 MB response size cap, bounded 429 retries, prototype-pollution rejection, and credential redaction', async () => {
		const polluted = JSON.parse('{"__proto__":{"polluted":true}}') as unknown;
		const protoResult = validateProviderRecord(polluted);
		expect(protoResult.valid).toBe(false);
		if (!protoResult.valid) {
			expect(protoResult.issues[0]?.rule).toBe('prototype-pollution');
		}

		expect(redactCredentials('Failed via http://user:s3cr3t@proxy.apify.com:8000')).toBe(
			'Failed via http://[REDACTED]@proxy.apify.com:8000',
		);

		let attempts = 0;
		const oversized = 'x'.repeat(NRPZS_MAX_RESPONSE_BYTES + 1);
		const res = await scrapeNrpzs(
			{
				startUrl: 'https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642',
				minDelayMs: 0,
				maxRetries: 2,
			},
			{
				dnsLookup: async () => [{ address: '195.113.187.10', family: 4 }],
				rateLimiter: { acquire: async () => {} },
				transport: {
					get: async () => {
						attempts += 1;
						return attempts === 1 ? { status: 429, body: '' } : { status: 200, body: oversized };
					},
				},
			},
		);
		expect(attempts).toBe(2);
		expect(res.telemetry.warnings.some((w) => w.includes('exceeded'))).toBe(true);
	});
});
