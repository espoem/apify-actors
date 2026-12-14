import { describe, expect, it } from 'vite-plus/test';
import { resolvePzrActorRuntimeInput } from './apifyAdapter.ts';
import { PZR_PPE_EVENTS, parsePraceZaRohemInput, runPraceZaRohemScrape } from './index.ts';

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
				const region = parsed.searchParams.get('prettyUrl') ?? 'all';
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

	it('resolves free-text locations once via autocomplete and sends keywords + prettyUrl=@lat,lon', async () => {
		const requestedUrls: string[] = [];
		const autocompleteTransport = {
			dnsLookup: publicDns,
			fetchImpl: async (url: string) => {
				requestedUrls.push(url);
				const parsed = new URL(url);
				if (parsed.pathname === '/backend-api/web/address/autocomplete') {
					return new Response(
						JSON.stringify([
							{
								label: 'Brno, okres Brno-město',
								city: 'Brno',
								coords: [49.19186, 16.61108],
								addressType: 'city',
							},
						]),
						{ status: 200 },
					);
				}
				const keyword = parsed.searchParams.get('keywords') ?? 'none';
				return new Response(
					JSON.stringify({
						adverts: [
							{
								id: `PZR-${keyword}`,
								title: `Developer (${keyword})`,
								company: 'Brno Tech s.r.o.',
								'personal-agency': false,
								valid: true,
							},
						],
						adverts_count: 1,
						numFound: 1,
					}),
					{ status: 200 },
				);
			},
		};

		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				searchQueries: ['programátor', 'typescript'],
				locations: ['brno'],
				radiusKm: 20,
				includeDetails: false,
				maxItems: 10,
			}),
			{
				mode: 'live',
				transport: autocompleteTransport,
				sleepImpl: async () => undefined,
			},
		);

		const autocompleteCalls = requestedUrls.filter((u) => u.includes('/address/autocomplete'));
		expect(autocompleteCalls).toHaveLength(1);
		expect(new URL(autocompleteCalls[0]).searchParams.get('text')).toBe('brno');

		const searchCalls = requestedUrls.filter((u) => u.includes('/search/for_web'));
		expect(searchCalls).toHaveLength(2);
		for (const call of searchCalls) {
			const parsed = new URL(call);
			expect(parsed.searchParams.get('prettyUrl')).toBe('@49.19186,16.61108');
			expect(parsed.searchParams.get('radius')).toBe('20');
			expect(parsed.searchParams.get('q')).toBeNull();
			expect(parsed.searchParams.get('locality')).toBeNull();
		}
		expect(searchCalls.map((u) => new URL(u).searchParams.get('keywords'))).toEqual([
			'programátor',
			'typescript',
		]);
		expect(result.records.map((r) => r.jobId)).toEqual(['PZR-programátor', 'PZR-typescript']);
	});

	it('enforces PPE charge caps and forces enablePayPerEvent when Actor.isAtHome()', async () => {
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

	it('triggers zero ARES/Atmoskop requests and charges by default when enrichments are disabled', async () => {
		const requestedHosts: string[] = [];
		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				enablePayPerEvent: true,
				maxItems: 5,
			}),
			{
				mode: 'live',
				transport: {
					dnsLookup: publicDns,
					fetchImpl: async (url: string) => {
						requestedHosts.push(new URL(url).hostname);
						return new Response(
							JSON.stringify({
								adverts: [
									{
										id: 'PZR-1',
										title: 'Skladník',
										company: 'Logistika Bohemia s.r.o.',
										atmoskop: {
											employer_satisfaction: 84,
											number_of_reviews: 19,
											stars: 4.2,
											url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
										},
									},
								],
								adverts_count: 1,
								numFound: 1,
							}),
							{ status: 200 },
						);
					},
				},
				sleepImpl: async () => undefined,
			},
		);

		expect(requestedHosts).toEqual(['www.pracezarohem.cz']);
		expect(result.records[0]?.companyIco).toBeUndefined();
		expect(result.records[0]?.employerRating).toBeUndefined();
		expect(result.telemetry.ppe.events[PZR_PPE_EVENTS.COMPANY_INFO]).toBeUndefined();
		expect(result.telemetry.ppe.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBeUndefined();
	});

	it('enriches ARES + Atmoskop with per-company cache deduplication (0 repeat calls/charges for duplicate employers)', async () => {
		let aresCalls = 0;
		let atmoskopCalls = 0;

		const result = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				includeCompanyInfo: true,
				includeEmployerRating: true,
				enablePayPerEvent: true,
				maxItems: 5,
			}),
			{
				mode: 'live',
				transport: {
					dnsLookup: publicDns,
					fetchImpl: async (url: string) => {
						const host = new URL(url).hostname;
						if (host === 'ares.gov.cz') {
							aresCalls += 1;
							return new Response(
								JSON.stringify({
									pocetCelkem: 1,
									ekonomickeSubjekty: [
										{
											ico: '27074358',
											obchodniJmeno: 'Logistika Bohemia s.r.o.',
											pravniForma: '112',
											sidlo: { textovaAdresa: 'Do Čertous 2622/14, Praha 9' },
											czNace: ['52100'],
										},
									],
								}),
								{ status: 200 },
							);
						}
						if (host === 'www.atmoskop.cz' || host === 'atmoskop.cz') {
							atmoskopCalls += 1;
							return new Response(
								`<div data-atmoskop-score="84" data-review-count="19">84%</div>
								<ul><li data-subscore-label="Mzda a benefity" data-subscore-value="82">82%</li></ul>`,
								{ status: 200 },
							);
						}
						return new Response(
							JSON.stringify({
								adverts: [
									{
										id: 'PZR-DUP-1',
										title: 'Skladník 1',
										company: 'Logistika Bohemia s.r.o.',
										atmoskop: {
											employer_satisfaction: 84,
											number_of_reviews: 19,
											stars: 4.2,
											url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
										},
									},
									{
										id: 'PZR-DUP-2',
										title: 'Skladník 2',
										company: 'LOGISTIKA BOHEMIA S.R.O.',
										atmoskop: {
											employer_satisfaction: 84,
											number_of_reviews: 19,
											stars: 4.2,
											url: 'https://atmoskop.cz/nazory-na-zamestnavatele/10001/',
										},
									},
								],
								adverts_count: 2,
								numFound: 2,
							}),
							{ status: 200 },
						);
					},
				},
				sleepImpl: async () => undefined,
			},
		);

		expect(result.records).toHaveLength(2);
		expect(aresCalls).toBe(1);
		expect(atmoskopCalls).toBe(1);
		expect(result.records[0]?.companyIco).toBe('27074358');
		expect(result.records[1]?.companyIco).toBe('27074358');
		expect(result.records[0]?.employerRating?.subScores).toEqual({ 'Mzda a benefity': 82 });
		expect(result.records[1]?.employerRating?.subScores).toEqual({ 'Mzda a benefity': 82 });
		expect(result.telemetry.ppe.events[PZR_PPE_EVENTS.COMPANY_INFO]).toBe(1);
		expect(result.telemetry.ppe.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBe(1);
	});

	it('halts enrichments gracefully when PPE charge cap is exhausted and skips unallowlisted Atmoskop hosts', async () => {
		let evilCalls = 0;
		const capped = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				includeCompanyInfo: true,
				includeEmployerRating: true,
				enablePayPerEvent: true,
				maxItems: 5,
			}),
			{
				mode: 'fixture',
				maxChargeEventsCap: 2, // 1 actor-start + 1 job-listing -> 0 left for enrichments
				sleepImpl: async () => undefined,
			},
		);

		expect(capped.records).toHaveLength(1);
		expect(capped.records[0]?.companyIco).toBeUndefined();
		expect(capped.records[0]?.employerRating).toBeUndefined();
		expect(capped.telemetry.ppe.limitReached).toBe(true);
		expect(capped.telemetry.ppe.events[PZR_PPE_EVENTS.COMPANY_INFO]).toBeUndefined();
		expect(capped.telemetry.ppe.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBeUndefined();

		const ssrfChecked = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				includeEmployerRating: true,
				enablePayPerEvent: true,
				maxItems: 2,
			}),
			{
				mode: 'live',
				transport: {
					dnsLookup: publicDns,
					fetchImpl: async (url: string) => {
						const host = new URL(url).hostname;
						if (host !== 'www.pracezarohem.cz') {
							evilCalls += 1;
						}
						return new Response(
							JSON.stringify({
								adverts: [
									{
										id: 'PZR-EVIL-1',
										title: 'Operátor',
										company: 'Evil Link s.r.o.',
										atmoskop: {
											url: 'https://evil.example/phish',
										},
									},
								],
								adverts_count: 1,
								numFound: 1,
							}),
							{ status: 200 },
						);
					},
				},
				sleepImpl: async () => undefined,
			},
		);

		expect(evilCalls).toBe(0);
		expect(ssrfChecked.records).toHaveLength(1);
		expect(ssrfChecked.records[0]?.employerRating).toBeUndefined();
		expect(ssrfChecked.telemetry.ppe.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBeUndefined();
		expect(ssrfChecked.telemetry.warnings.some((w) => w.includes('Atmoskop'))).toBe(true);
	});

	it('enforces strict client-side salary filtering with 160 h/mo hourly-to-monthly normalization', async () => {
		const adverts = [
			{
				id: 'PZR-SAL-NULL',
				title: 'Undisclosed Salary Role',
				company: 'Firma A',
				salary: null,
			},
			{
				id: 'PZR-SAL-LOW-MO',
				title: 'Low Monthly Role',
				company: 'Firma B',
				salary: '1 800 - 2 000 Kč / měsíc',
			},
			{
				id: 'PZR-SAL-RANGE-PASS',
				title: 'Range Reaching Threshold',
				company: 'Firma C',
				salary: '35 000 - 45 000 Kč / měsíc',
			},
			{
				id: 'PZR-SAL-HIGH-MO',
				title: 'High Monthly Role',
				company: 'Firma D',
				salary: '45 000 - 48 000 Kč / měsíc',
			},
			{
				id: 'PZR-SAL-HOUR-PASS',
				title: 'Hourly Passing 40k/mo (250 * 160 = 40000)',
				company: 'Firma E',
				salary: '250 Kč / hodina',
			},
			{
				id: 'PZR-SAL-HOUR-FAIL',
				title: 'Hourly Below 40k/mo (200 * 160 = 32000)',
				company: 'Firma F',
				salary: '200 Kč / hodina',
			},
		];

		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async () =>
				new Response(
					JSON.stringify({
						adverts,
						adverts_count: adverts.length,
						numFound: adverts.length,
					}),
					{ status: 200 },
				),
		};

		const monthlyResult = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				salaryMin: 40000,
				salaryPeriod: 'month',
				maxItems: 10,
			}),
			{
				mode: 'live',
				transport,
				sleepImpl: async () => undefined,
			},
		);

		expect(monthlyResult.records.map((r) => r.jobId)).toEqual([
			'PZR-SAL-RANGE-PASS',
			'PZR-SAL-HIGH-MO',
			'PZR-SAL-HOUR-PASS',
		]);
		expect(monthlyResult.telemetry.filteredOutCount).toBe(3);

		const hourlyResult = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				includeDetails: false,
				salaryMin: 180,
				salaryPeriod: 'hour',
				maxItems: 10,
			}),
			{
				mode: 'live',
				transport,
				sleepImpl: async () => undefined,
			},
		);

		// 35k-45k/mo -> 45000/160 = 281.25/h >= 180 (pass)
		// 45k-48k/mo -> 48000/160 = 300/h >= 180 (pass)
		// 250/h >= 180 (pass)
		// 200/h >= 180 (pass)
		// null & 1800-2000/mo (12.5/h) dropped
		expect(hourlyResult.records.map((r) => r.jobId)).toEqual([
			'PZR-SAL-RANGE-PASS',
			'PZR-SAL-HIGH-MO',
			'PZR-SAL-HOUR-PASS',
			'PZR-SAL-HOUR-FAIL',
		]);
		expect(hourlyResult.telemetry.filteredOutCount).toBe(2);
	});

	it('emits a non-breaking warning when sortBy="distance" is used without locations, regions, or startUrls', async () => {
		const noOriginResult = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				sortBy: 'distance',
				includeDetails: false,
				maxItems: 3,
			}),
			{
				mode: 'fixture',
				sleepImpl: async () => undefined,
			},
		);

		expect(noOriginResult.telemetry.warnings.some((w) => w.includes('sortBy="distance"'))).toBe(
			true,
		);

		const withOriginResult = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				sortBy: 'distance',
				locations: ['Brno'],
				includeDetails: false,
				maxItems: 3,
			}),
			{
				mode: 'fixture',
				sleepImpl: async () => undefined,
			},
		);

		expect(withOriginResult.telemetry.warnings.some((w) => w.includes('sortBy="distance"'))).toBe(
			false,
		);
	});

	it('preserves @lat,lon coordinates and radius from startUrls without leaking coords into keywords', async () => {
		const requestedUrls: string[] = [];
		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async (url: string) => {
				requestedUrls.push(url);
				return new Response(
					JSON.stringify({
						adverts: [
							{
								id: 'PZR-BRNO-1',
								title: 'Operátor výroby',
								company: 'Brno s.r.o.',
								location: {
									place: 'Brno-město',
									coords: ['49.1951', '16.6068'],
									distance: 0.4,
									'distance-str': '0,4 km',
								},
							},
						],
						adverts_count: 1,
						numFound: 1,
					}),
					{ status: 200 },
				);
			},
		};

		const bareResult = await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				startUrls: ['https://www.pracezarohem.cz/nabidky/@49.1951,16.6068'],
				sortBy: 'distance',
				includeDetails: false,
				maxItems: 5,
			}),
			{
				mode: 'live',
				transport,
				sleepImpl: async () => undefined,
			},
		);
		expect(bareResult.records).toHaveLength(1);
		expect(bareResult.telemetry.warnings.some((w) => w.includes('sortBy="distance"'))).toBe(false);
		expect(requestedUrls.length).toBeGreaterThan(0);
		const bareApiUrl = new URL(requestedUrls[0] ?? '');
		expect(bareApiUrl.searchParams.get('prettyUrl')).toBe('@49.1951,16.6068');
		expect(bareApiUrl.searchParams.get('radius')).toBe('20');
		expect(bareApiUrl.searchParams.get('keywords')).toBeNull();

		requestedUrls.length = 0;
		await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				startUrls: [
					'https://www.pracezarohem.cz/nabidky/@49.1951,16.6068?radius=15&keywords=skladnik',
				],
				includeDetails: false,
				maxItems: 5,
			}),
			{
				mode: 'live',
				transport,
				sleepImpl: async () => undefined,
			},
		);
		expect(requestedUrls.length).toBeGreaterThan(0);
		const keywordApiUrl = new URL(requestedUrls[0] ?? '');
		expect(keywordApiUrl.searchParams.get('prettyUrl')).toBe('@49.1951,16.6068');
		expect(keywordApiUrl.searchParams.get('radius')).toBe('15');
		expect(keywordApiUrl.searchParams.get('keywords')).toBe('skladnik');

		requestedUrls.length = 0;
		await runPraceZaRohemScrape(
			parsePraceZaRohemInput({
				startUrls: ['https://www.pracezarohem.cz/nabidky?prettyUrl=@49.1951,16.6068&radius=30'],
				includeDetails: false,
				maxItems: 5,
			}),
			{
				mode: 'live',
				transport,
				sleepImpl: async () => undefined,
			},
		);
		expect(requestedUrls.length).toBeGreaterThan(0);
		const prettyUrlApiUrl = new URL(requestedUrls[0] ?? '');
		expect(prettyUrlApiUrl.searchParams.get('prettyUrl')).toBe('@49.1951,16.6068');
		expect(prettyUrlApiUrl.searchParams.get('radius')).toBe('30');
		expect(prettyUrlApiUrl.searchParams.get('keywords')).toBeNull();
	});
});
