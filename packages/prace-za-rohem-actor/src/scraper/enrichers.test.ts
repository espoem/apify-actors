import { Effect, Layer } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import { ChargeMeter, makeChargeMeterLayer } from '@espoem/scraper-core/guardrails';
import { makeFriendlyRateLimiterLayer } from '@espoem/scraper-core/rateLimiter';
import { PZR_PPE_EVENTS } from './contracts.ts';
import {
	ARES_SEARCH_ENDPOINT,
	PZR_ENRICHMENT_MIN_DELAY_MS,
	makeAresEnricher,
	makeAtmoskopEnricher,
	normalizeCompanyCacheKey,
	parseAtmoskopDetailHtml,
} from './enrichers.ts';

const publicDns = async () => [{ address: '185.10.20.30', family: 4 }];
const privateDns = async () => [{ address: '127.0.0.1', family: 4 }];

const ARES_FIXTURE_PAYLOAD = {
	pocetCelkem: 1,
	ekonomickeSubjekty: [
		{
			ico: '27074358',
			obchodniJmeno: 'Logistika Bohemia s.r.o.',
			pravniForma: '112',
			sidlo: {
				textovaAdresa: 'Do Čertous 2622/14, Horní Počernice, 193 00 Praha 9',
			},
			czNace: ['52100', '49410'],
		},
	],
};

const ATMOSKOP_FIXTURE_HTML = `<!doctype html>
<html lang="cs">
<head>
	<title>Logistika Bohemia s.r.o. – Atmoskop.cz</title>
	<script type="application/ld+json">
		{"@context":"https://schema.org","@type":"Organization","name":"Logistika Bohemia s.r.o.","aggregateRating":{"@type":"AggregateRating","ratingValue":4.2,"reviewCount":19}}
	</script>
</head>
<body>
	<div class="rating-summary" data-atmoskop-score="84" data-review-count="19">84 %</div>
	<ul class="subscores">
		<li data-subscore-label="Mzda a benefity" data-subscore-value="82"><span>Mzda a benefity</span><strong>82 %</strong></li>
		<li data-subscore-label="Pracovní atmosféra" data-subscore-value="88"><span>Pracovní atmosféra</span><strong>88 %</strong></li>
		<li data-subscore-label="Vedení a komunikace" data-subscore-value="79"><span>Vedení a komunikace</span><strong>79 %</strong></li>
	</ul>
	<script>alert('xss')</script>
</body>
</html>`;

function makeTestLayer(options: { enabled: boolean; maxEventsCap?: number }) {
	return Layer.mergeAll(
		makeFriendlyRateLimiterLayer({
			minDelayMs: PZR_ENRICHMENT_MIN_DELAY_MS,
			jitterRatio: 0,
			maxBackoffMs: 120_000,
			sleepImpl: async () => undefined,
		}),
		makeChargeMeterLayer({
			enabled: options.enabled,
			maxEventsCap: options.maxEventsCap,
		}),
	);
}

describe('ARES & Atmoskop external enrichers', () => {
	it('normalizes Czech company names deterministically for cache deduplication', () => {
		expect(normalizeCompanyCacheKey('  Logistika Bohemia s.r.o.  ')).toBe(
			normalizeCompanyCacheKey('LOGISTIKA  BOHEMIA S.R.O.'),
		);
		expect(normalizeCompanyCacheKey('Česká Pošta, s.p.')).toBe('ceska posta s p');
	});

	it('queries ARES once per unique normalized company, caches hits with 0 repeat requests/charges', async () => {
		let fetchCalls = 0;
		const seenUrls: string[] = [];
		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async (url: string) => {
				fetchCalls += 1;
				seenUrls.push(url);
				return new Response(JSON.stringify(ARES_FIXTURE_PAYLOAD), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				});
			},
		};

		const ares = makeAresEnricher({ enabled: true, enablePayPerEvent: true, transport });

		const result = await Effect.runPromise(
			Effect.gen(function* () {
				const first = yield* ares.enrich('Logistika Bohemia s.r.o.');
				const second = yield* ares.enrich('  LOGISTIKA BOHEMIA S.R.O. ');
				const meter = yield* ChargeMeter;
				const ledger = yield* meter.getLedger();
				return { first, second, ledger };
			}).pipe(Effect.provide(makeTestLayer({ enabled: true, maxEventsCap: 5 }))),
		);

		expect(fetchCalls).toBe(1);
		expect(seenUrls).toEqual([ARES_SEARCH_ENDPOINT]);
		expect(result.first.cached).toBe(false);
		expect(result.first.charged).toBe(true);
		expect(result.first.data).toEqual({
			companyIco: '27074358',
			companyLegalForm: '112',
			companyAddress: 'Do Čertous 2622/14, Horní Počernice, 193 00 Praha 9',
			companyNace: '52100',
		});
		expect(result.second.cached).toBe(true);
		expect(result.second.charged).toBe(false);
		expect(result.second.data).toEqual(result.first.data);
		expect(result.ledger.events[PZR_PPE_EVENTS.COMPANY_INFO]).toBe(1);
		expect(result.ledger.totalEvents).toBe(1);
	});

	it('extracts structured Atmoskop sub-scores safely (no raw HTML), caches per company/URL, and charges once', async () => {
		let fetchCalls = 0;
		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async () => {
				fetchCalls += 1;
				return new Response(ATMOSKOP_FIXTURE_HTML, {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' },
				});
			},
		};

		const atmoskop = makeAtmoskopEnricher({ enabled: true, enablePayPerEvent: true, transport });

		const result = await Effect.runPromise(
			Effect.gen(function* () {
				const first = yield* atmoskop.enrich({
					company: 'Logistika Bohemia s.r.o.',
					atmoskopUrl: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
				});
				const second = yield* atmoskop.enrich({
					company: 'Logistika Bohemia s.r.o.',
					atmoskopUrl: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
				});
				const meter = yield* ChargeMeter;
				const ledger = yield* meter.getLedger();
				return { first, second, ledger };
			}).pipe(Effect.provide(makeTestLayer({ enabled: true, maxEventsCap: 5 }))),
		);

		expect(fetchCalls).toBe(1);
		expect(result.first.cached).toBe(false);
		expect(result.first.charged).toBe(true);
		expect(result.first.data).toEqual({
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
			overallScore: 84,
			reviewCount: 19,
			subScores: {
				'Mzda a benefity': 82,
				'Pracovní atmosféra': 88,
				'Vedení a komunikace': 79,
			},
		});
		expect(JSON.stringify(result.first.data)).not.toContain('<script');
		expect(result.second.cached).toBe(true);
		expect(result.second.charged).toBe(false);
		expect(result.second.data).toEqual(result.first.data);
		expect(result.ledger.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBe(1);
	});

	it('halts enrichments gracefully when PPE charge cap is exhausted without making extra HTTP calls', async () => {
		let fetchCalls = 0;
		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async () => {
				fetchCalls += 1;
				return new Response(JSON.stringify(ARES_FIXTURE_PAYLOAD), { status: 200 });
			},
		};

		const ares = makeAresEnricher({ enabled: true, enablePayPerEvent: true, transport });

		const result = await Effect.runPromise(
			Effect.gen(function* () {
				const first = yield* ares.enrich('Logistika Bohemia s.r.o.');
				const second = yield* ares.enrich('Moravia Express a.s.');
				const third = yield* ares.enrich('Silesia Cargo s.r.o.');
				const meter = yield* ChargeMeter;
				const ledger = yield* meter.getLedger();
				return { first, second, third, ledger };
			}).pipe(Effect.provide(makeTestLayer({ enabled: true, maxEventsCap: 1 }))),
		);

		expect(fetchCalls).toBe(2);
		expect(result.first.data?.companyIco).toBe('27074358');
		expect(result.second.data).toBeNull();
		expect(result.second.limitReached).toBe(true);
		expect(result.third.data).toBeNull();
		expect(result.third.limitReached).toBe(true);
		expect(result.ledger.limitReached).toBe(true);
		expect(result.ledger.totalEvents).toBe(1);
	});

	it('rejects unallowlisted hosts, SSRF redirects, DNS rebinding, and >2MB payloads', async () => {
		let fetchCalls = 0;
		const atmoskop = makeAtmoskopEnricher({
			enabled: true,
			enablePayPerEvent: true,
			transport: {
				dnsLookup: publicDns,
				fetchImpl: async () => {
					fetchCalls += 1;
					return new Response(ATMOSKOP_FIXTURE_HTML, { status: 200 });
				},
			},
		});

		const badHostExit = await Effect.runPromiseExit(
			atmoskop
				.enrich({
					company: 'Evil Corp',
					atmoskopUrl: 'https://evil.example/atmoskop',
				})
				.pipe(Effect.provide(makeTestLayer({ enabled: true, maxEventsCap: 5 }))),
		);
		expect(badHostExit._tag).toBe('Failure');
		expect(fetchCalls).toBe(0);

		const redirectAres = makeAresEnricher({
			enabled: true,
			enablePayPerEvent: false,
			transport: {
				dnsLookup: publicDns,
				fetchImpl: async () =>
					new Response(null, {
						status: 302,
						headers: { location: 'https://evil.example/steal' },
					}),
			},
		});
		const redirectExit = await Effect.runPromiseExit(
			redirectAres
				.enrich('Logistika Bohemia s.r.o.')
				.pipe(Effect.provide(makeTestLayer({ enabled: false }))),
		);
		expect(redirectExit._tag).toBe('Failure');

		const dnsRebindAres = makeAresEnricher({
			enabled: true,
			enablePayPerEvent: false,
			transport: {
				dnsLookup: privateDns,
				fetchImpl: async () => new Response(JSON.stringify(ARES_FIXTURE_PAYLOAD), { status: 200 }),
			},
		});
		const dnsExit = await Effect.runPromiseExit(
			dnsRebindAres
				.enrich('Logistika Bohemia s.r.o.')
				.pipe(Effect.provide(makeTestLayer({ enabled: false }))),
		);
		expect(dnsExit._tag).toBe('Failure');

		const oversizedAres = makeAresEnricher({
			enabled: true,
			enablePayPerEvent: false,
			transport: {
				dnsLookup: publicDns,
				maxResponseBytes: 64,
				fetchImpl: async () =>
					new Response(JSON.stringify(ARES_FIXTURE_PAYLOAD), {
						status: 200,
						headers: { 'content-length': '2048' },
					}),
			},
		});
		const sizeExit = await Effect.runPromiseExit(
			oversizedAres
				.enrich('Logistika Bohemia s.r.o.')
				.pipe(Effect.provide(makeTestLayer({ enabled: false }))),
		);
		expect(sizeExit._tag).toBe('Failure');
	});

	it('parses Atmoskop ratings from Next.js __NEXT_DATA__ initialApolloState ProfileOverview', () => {
		const nextDataHtml = `<!doctype html>
<html lang="cs">
<head><title>Adecco – Atmoskop.cz</title></head>
<body>
	<div id="__next">SSR content</div>
	<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
		props: {
			pageProps: {
				initialApolloState: {
					ROOT_QUERY: {
						__typename: 'Query',
						'profileOverview({"employerId":"2921530"})': {
							__typename: 'ProfileOverview',
							employerSatisfaction: 65,
							countOfReviews: 117,
							colleaguesSatisfaction: 78,
							bossSatisfaction: 70,
						},
					},
				},
			},
		},
	})}</script>
</body>
</html>`;

		const parsed = parseAtmoskopDetailHtml(
			nextDataHtml,
			'https://www.atmoskop.cz/nazory-na-zamestnavatele/2921530-adecco-spol-s-r-o',
		);

		expect(parsed).toEqual({
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/2921530-adecco-spol-s-r-o',
			overallScore: 65,
			reviewCount: 117,
			subScores: {
				colleagues: 78,
				boss: 70,
			},
		});
	});

	it('omits non-numeric sub-scores in __NEXT_DATA__ and supports Apollo __ref resolution', () => {
		const nextDataRefHtml = `<!doctype html>
<html lang="cs">
<body>
	<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
		props: {
			pageProps: {
				initialApolloState: {
					'ProfileOverview:2966919': {
						__typename: 'ProfileOverview',
						employerSatisfaction: 73,
						countOfReviews: 2,
						colleaguesSatisfaction: 80,
						bossSatisfaction: null,
					},
					ROOT_QUERY: {
						'profileOverview({"employerId":"2966919"})': {
							__ref: 'ProfileOverview:2966919',
						},
					},
				},
			},
		},
	})}</script>
</body>
</html>`;

		const parsed = parseAtmoskopDetailHtml(
			nextDataRefHtml,
			'https://www.atmoskop.cz/nazory-na-zamestnavatele/2966919-omnitron-s-r-o',
		);

		expect(parsed).toEqual({
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/2966919-omnitron-s-r-o',
			overallScore: 73,
			reviewCount: 2,
			subScores: {
				colleagues: 80,
			},
		});
	});

	it('does not charge PPE when Atmoskop or ARES returns empty enrichment data and caches the miss', async () => {
		let atmoskopFetches = 0;
		const atmoskop = makeAtmoskopEnricher({
			enabled: true,
			enablePayPerEvent: true,
			transport: {
				dnsLookup: publicDns,
				fetchImpl: async () => {
					atmoskopFetches += 1;
					return new Response(
						'<!doctype html><html><body><div>No reviews yet</div></body></html>',
						{
							status: 200,
							headers: { 'content-type': 'text/html; charset=utf-8' },
						},
					);
				},
			},
		});

		let aresFetches = 0;
		const ares = makeAresEnricher({
			enabled: true,
			enablePayPerEvent: true,
			transport: {
				dnsLookup: publicDns,
				fetchImpl: async () => {
					aresFetches += 1;
					return new Response(JSON.stringify({ pocetCelkem: 0, ekonomickeSubjekty: [] }), {
						status: 200,
						headers: { 'content-type': 'application/json' },
					});
				},
			},
		});

		const result = await Effect.runPromise(
			Effect.gen(function* () {
				const atmoskopFirst = yield* atmoskop.enrich({
					company: 'Empty Rating Corp',
					atmoskopUrl: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/9999999-empty',
				});
				const atmoskopSecond = yield* atmoskop.enrich({
					company: 'Empty Rating Corp',
					atmoskopUrl: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/9999999-empty',
				});
				const aresFirst = yield* ares.enrich('Unknown Subject s.r.o.');
				const aresSecond = yield* ares.enrich('Unknown Subject s.r.o.');
				const meter = yield* ChargeMeter;
				const ledger = yield* meter.getLedger();
				return { atmoskopFirst, atmoskopSecond, aresFirst, aresSecond, ledger };
			}).pipe(Effect.provide(makeTestLayer({ enabled: true, maxEventsCap: 5 }))),
		);

		expect(atmoskopFetches).toBe(1);
		expect(result.atmoskopFirst).toEqual({
			data: null,
			cached: false,
			charged: false,
			limitReached: false,
		});
		expect(result.atmoskopSecond).toEqual({
			data: null,
			cached: true,
			charged: false,
			limitReached: false,
		});

		expect(aresFetches).toBe(1);
		expect(result.aresFirst).toEqual({
			data: null,
			cached: false,
			charged: false,
			limitReached: false,
		});
		expect(result.aresSecond).toEqual({
			data: null,
			cached: true,
			charged: false,
			limitReached: false,
		});

		expect(result.ledger.totalEvents).toBe(0);
		expect(result.ledger.events[PZR_PPE_EVENTS.EMPLOYER_RATING]).toBeUndefined();
		expect(result.ledger.events[PZR_PPE_EVENTS.COMPANY_INFO]).toBeUndefined();
	});
});
