import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { EMA_ACKNOWLEDGEMENT, extractMedicineFromHtml, validateMedicineRecord } from './extract.ts';
import { EMA_PPE_EVENTS, scrapeEma } from './index.ts';

const FIXTURES_DIR = resolve(import.meta.dirname, '../fixtures');

function readFixture(name: string): string {
	return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

describe('@espoem/ema-epar-scraper (offline fixtures + SSRF + PPE)', () => {
	it.each([
		[
			'ema-epar-ozempic.html',
			'https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic',
			'Ozempic',
		],
		['ema-epar-humira.html', 'https://www.ema.europa.eu/en/medicines/human/EPAR/humira', 'Humira'],
		[
			'ema-epar-keytruda.html',
			'https://www.ema.europa.eu/en/medicines/human/EPAR/keytruda',
			'Keytruda',
		],
	])(
		'extracts and validates live EPAR capture %s with EMA acknowledgement',
		(file, url, expectedName) => {
			const result = extractMedicineFromHtml(readFixture(file), url);
			expect(result.valid).toBe(true);
			if (result.valid) {
				expect(result.record.name).toBe(expectedName);
				expect(result.record.epar_url).toBe(url);
				expect(result.record.product_number).toMatch(/^EMEA\/H\/C\/[0-9]{6}$/);
				expect(result.record.acknowledgement).toEqual(EMA_ACKNOWLEDGEMENT);
			}
		},
	);

	it('rejects invalid medicine records (zero product number, bad calendar date, bad status)', () => {
		const bad = validateMedicineRecord({
			product_number: 'EMEA/H/C/000000',
			name: 'Test',
			active_substance: 'Substance',
			authorisation_status: 'unknown',
			authorised_on: '2025-02-29',
			marketing_authorisation_holder: 'Holder',
			epar_url: 'ftp://example.com',
			acknowledgement: { source: 'other' },
		});
		expect(bad.valid).toBe(false);
		if (!bad.valid) {
			const paths = bad.issues.map((i) => i.path);
			expect(paths).toContain('/product_number');
			expect(paths).toContain('/authorisation_status');
			expect(paths).toContain('/authorised_on');
			expect(paths).toContain('/epar_url');
		}
	});

	it('blocks SSRF against foreign hosts and private IPs before transport runs', async () => {
		let called = false;
		const transport = {
			get: async () => {
				called = true;
				return { status: 200, body: '' };
			},
		};

		await expect(
			scrapeEma(
				{ eparUrls: ['https://attacker.example.com/en/medicines/human/EPAR/ozempic'] },
				{ transport },
			),
		).rejects.toThrow();
		expect(called).toBe(false);

		await expect(
			scrapeEma(
				{ eparUrls: ['https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic'] },
				{
					transport,
					dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
				},
			),
		).rejects.toThrow();
		expect(called).toBe(false);
	});

	it('scrapes direct EPAR URLs end-to-end with pluggable transport, sink, and PPE metering', async () => {
		const ozempicHtml = readFixture('ema-epar-ozempic.html');
		const humiraHtml = readFixture('ema-epar-humira.html');
		const sinkProducts: string[] = [];
		const charged: string[] = [];

		const result = await scrapeEma(
			{
				eparUrls: [
					'https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic',
					'https://www.ema.europa.eu/en/medicines/human/EPAR/humira',
				],
				maxRecords: 10,
				minDelayMs: 0,
				enablePayPerEvent: true,
			},
			{
				dnsLookup: async () => [{ address: '104.18.20.30', family: 4 }],
				rateLimiter: { acquire: async () => {} },
				transport: {
					get: async (url) => ({
						status: 200,
						body: url.pathname.endsWith('/humira') ? humiraHtml : ozempicHtml,
					}),
				},
				sink: async (record) => {
					sinkProducts.push(record.product_number);
				},
				charge: async (eventName, count) => {
					charged.push(eventName);
					return { chargedCount: count, eventChargeLimitReached: false };
				},
			},
		);

		expect(result.records).toHaveLength(2);
		expect(sinkProducts).toHaveLength(2);
		expect(charged).toEqual([
			EMA_PPE_EVENTS.actorStart,
			EMA_PPE_EVENTS.medicineRecord,
			EMA_PPE_EVENTS.medicineRecord,
		]);
		expect(result.telemetry.recordsRejected).toBe(0);
	});
});
