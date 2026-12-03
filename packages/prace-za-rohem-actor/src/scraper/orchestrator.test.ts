import { describe, expect, it } from 'vite-plus/test';
import {
	PZR_PPE_EVENTS,
	parsePraceZaRohemInput,
	recordsToCsv,
	resolvePzrActorRuntimeInput,
	runPraceZaRohemScrape,
} from './index.ts';

const publicDns = async () => [{ address: '185.10.20.30', family: 4 }];

describe('Práce za Rohem orchestrator & SDK barrel', () => {
	it('runs end-to-end in fixture mode with extractContacts=false (zero PII) and native Atmoskop', async () => {
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				searchQueries: ['skladník'],
				maxItems: 10,
				extractContacts: false,
			}),
			{
				mode: 'fixture',
				sleepImpl: async () => undefined,
			},
		);

		expect(result.telemetry.mode).toBe('fixture');
		expect(result.records.length).toBeGreaterThanOrEqual(3);
		for (const record of result.records) {
			expect(record.contactName).toBeNull();
			expect(record.contactEmails).toEqual([]);
			expect(record.contactPhones).toEqual([]);
		}
		expect(result.records.some((r) => r.atmoskop !== null)).toBe(true);
	});

	it('populates recruiter contacts when extractContacts=true and auto-enables details', async () => {
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				searchQueries: ['skladník'],
				includeDetails: false,
				extractContacts: true,
				maxItems: 10,
			}),
			{
				mode: 'fixture',
				sleepImpl: async () => undefined,
			},
		);

		expect(result.input.includeDetails).toBe(true);
		expect(result.telemetry.detailsFetched).toBeGreaterThan(0);
		expect(result.records.some((r) => r.contactName !== null)).toBe(true);
		expect(result.records.some((r) => r.contactEmails.length > 0)).toBe(true);
		expect(result.records.some((r) => r.contactPhones.length > 0)).toBe(true);
	});

	it('applies client-side filters (onlyDirectEmployers, excludeKeywords, publishedWithinDays)', async () => {
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				onlyDirectEmployers: true,
				excludeKeywords: ['řidič'],
				publishedWithinDays: 14,
				maxItems: 10,
			}),
			{
				mode: 'fixture',
				nowMs: Date.parse('2026-12-03T12:00:00.000Z'),
				sleepImpl: async () => undefined,
			},
		);

		expect(result.records.every((r) => !r.isAgency)).toBe(true);
		expect(result.records.every((r) => !r.title.toLowerCase().includes('řidič'))).toBe(true);
		expect(result.telemetry.filteredOutCount).toBeGreaterThan(0);
	});

	it('skips previously seen job IDs via DeduplicationStore when deduplicateAcrossRuns=true', async () => {
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				deduplicateAcrossRuns: true,
				maxItems: 10,
			}),
			{
				mode: 'fixture',
				initialSeenJobIds: ['PZR-390990'],
				sleepImpl: async () => undefined,
			},
		);

		expect(result.records.some((r) => r.jobId === 'PZR-390990')).toBe(false);
		expect(result.telemetry.duplicatesSkipped).toBeGreaterThanOrEqual(1);
	});

	it('warns when numFound > 5050 without partitionByRegion and supports partitionByRegion across 14 kraje', async () => {
		const highVolumeTransport = {
			dnsLookup: publicDns,
			fetchImpl: async (url: string) => {
				if (url.includes('/adverts/')) {
					return new Response(
						JSON.stringify({ id: 'PZR-900001', title: 'Operátor', company: 'Firma a.s.' }),
						{ status: 200 },
					);
				}
				const parsed = new URL(url);
				const region = parsed.searchParams.get('region') ?? 'all';
				return new Response(
					JSON.stringify({
						adverts: [
							{
								id: `PZR-${region}`,
								title: `Operátor (${region})`,
								company: 'Firma a.s.',
								'personal-agency': false,
								valid: true,
							},
						],
						adverts_count: 1,
						numFound: 20714,
					}),
					{ status: 200 },
				);
			},
		};

		const unpartitioned = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				maxItems: 1,
				partitionByRegion: false,
			}),
			{
				mode: 'live',
				transport: highVolumeTransport,
				sleepImpl: async () => undefined,
			},
		);
		expect(unpartitioned.telemetry.warnings.some((w) => w.includes('5050'))).toBe(true);
		expect(unpartitioned.telemetry.regionPartitionsUsed).toBe(0);

		const partitioned = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				maxItems: 20,
				partitionByRegion: true,
			}),
			{
				mode: 'live',
				transport: highVolumeTransport,
				sleepImpl: async () => undefined,
			},
		);
		expect(partitioned.telemetry.regionPartitionsUsed).toBe(14);
		expect(partitioned.records).toHaveLength(14);
	});

	it('enforces PPE charge caps, forces enablePayPerEvent when Actor.isAtHome(), and neutralizes CSV formulas', async () => {
		const input = parsePraceZaRohemInput({ enablePayPerEvent: false, maxItems: 5 });
		expect(resolvePzrActorRuntimeInput(input, false).enablePayPerEvent).toBe(false);
		expect(resolvePzrActorRuntimeInput(input, true).enablePayPerEvent).toBe(true);

		const chargedRun = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				enablePayPerEvent: true,
				maxItems: 5,
			}),
			{
				mode: 'fixture',
				maxChargeEventsCap: 2, // 1 actor-start + 1 job-listing
				sleepImpl: async () => undefined,
			},
		);

		expect(chargedRun.telemetry.ppe.enabled).toBe(true);
		expect(chargedRun.telemetry.ppe.events[PZR_PPE_EVENTS.ACTOR_START]).toBe(1);
		expect(chargedRun.telemetry.ppe.events[PZR_PPE_EVENTS.JOB_LISTING]).toBe(1);
		expect(chargedRun.records).toHaveLength(1);
		expect(chargedRun.telemetry.ppe.limitReached).toBe(true);

		const csv = recordsToCsv(
			[{ title: '=HYPERLINK("http://evil")', company: 'Safe Corp' }],
			['title', 'company'],
		);
		expect(csv).toContain("'=HYPERLINK");
	});

	it('extracts direct startUrls (job detail URL and /nabidky/ facet URL)', async () => {
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				startUrls: ['https://www.pracezarohem.cz/dl/jd/PZR-390990'],
				maxItems: 5,
			}),
			{
				mode: 'fixture',
				sleepImpl: async () => undefined,
			},
		);
		expect(result.records).toHaveLength(1);
		expect(result.records[0]?.jobId).toBe('PZR-390990');
		expect(result.telemetry.detailsFetched).toBe(1);
	});
});
