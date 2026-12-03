import { describe, expect, it } from 'vite-plus/test';
import { Effect } from 'effect';
import { makeFriendlyRateLimiterLayer } from '@espoem/scraper-core/rateLimiter';
import {
	PZR_CZECH_REGIONS,
	PZR_EDUCATION_CODES,
	PZR_EMPLOYMENT_TYPE_CODES,
	PZR_SALARY_PERIOD_CODES,
	buildPzrDetailUrl,
	buildPzrSearchUrl,
	classifyPzrStartUrlEffect,
	compilePzrTargetUrls,
	fetchPzrAdvertDetailEffect,
	fetchPzrAutocompleteEffect,
	fetchPzrGisNavigatorEffect,
	fetchPzrSearchPageEffect,
} from './apiClient.ts';
import { parsePraceZaRohemInput } from './contracts.ts';

const publicDns = async () => [{ address: '185.10.20.30', family: 4 }];
const privateDns = async () => [{ address: '127.0.0.1', family: 4 }];

const fastRateLimiterLayer = makeFriendlyRateLimiterLayer({
	minDelayMs: 1,
	jitterRatio: 0,
	maxBackoffMs: 10,
	sleepImpl: async () => undefined,
});

describe('Práce za Rohem API client', () => {
	it('maps exact Czech filter codebooks and 14 Czech regions', () => {
		expect(PZR_EMPLOYMENT_TYPE_CODES).toEqual({
			'full-time': '201300001',
			'part-time': '201300002',
			temporary: '201300004',
		});
		expect(PZR_EDUCATION_CODES).toEqual({
			any: '203400008',
			elementary: '203400001',
			apprenticeship: '203400002',
			secondary: '203400003',
			university: '203400005',
		});
		expect(PZR_SALARY_PERIOD_CODES).toEqual({
			month: '209800002',
			hour: '209800004',
		});
		expect(PZR_CZECH_REGIONS).toHaveLength(14);
	});

	it('builds search URLs with Czech codebook params and enforces start <= 5000', () => {
		const url = buildPzrSearchUrl({
			query: 'skladník',
			location: 'Praha',
			radiusKm: 25,
			employmentTypes: ['full-time', 'temporary'],
			educationLevel: 'secondary',
			salaryMin: 40000,
			salaryPeriod: 'month',
			sortBy: 'distance',
			start: 50,
			limit: 50,
		});
		const parsed = new URL(url);
		expect(parsed.origin).toBe('https://www.pracezarohem.cz');
		expect(parsed.pathname).toBe('/backend-api/web/search/for_web');
		expect(parsed.searchParams.get('language')).toBe('cs');
		expect(parsed.searchParams.get('q')).toBe('skladník');
		expect(parsed.searchParams.get('locality')).toBe('Praha');
		expect(parsed.searchParams.get('radius')).toBe('25');
		expect(parsed.searchParams.get('employmentTypes')).toBe('201300001|201300004');
		expect(parsed.searchParams.get('education')).toBe('203400003');
		expect(parsed.searchParams.get('salary')).toBe('40000');
		expect(parsed.searchParams.get('salaryPeriod')).toBe('209800002');
		expect(parsed.searchParams.get('sort')).toBe('distance');
		expect(parsed.searchParams.get('start')).toBe('50');
		expect(parsed.searchParams.get('limit')).toBe('50');

		expect(() =>
			buildPzrSearchUrl({
				start: 5001,
				limit: 50,
			}),
		).toThrow(/5000/);
	});

	it('classifies direct startUrls and rejects unallowlisted hosts', async () => {
		const detail = await Effect.runPromise(
			classifyPzrStartUrlEffect('https://www.pracezarohem.cz/dl/jd/PZR-390990'),
		);
		expect(detail).toEqual({
			kind: 'detail',
			jobId: 'PZR-390990',
			url: buildPzrDetailUrl('PZR-390990'),
		});

		const facet = await Effect.runPromise(
			classifyPzrStartUrlEffect('https://www.pracezarohem.cz/nabidky/jihomoravsky-kraj/ridic'),
		);
		expect(facet.kind).toBe('search-page');

		const blocked = await Effect.runPromiseExit(
			classifyPzrStartUrlEffect('https://evil.example.com/dl/jd/PZR-390990'),
		);
		expect(blocked._tag).toBe('Failure');
	});

	it('compiles target URLs for partitionByRegion across all 14 Czech kraje', () => {
		const input = parsePraceZaRohemInput({
			searchQueries: ['řidič'],
			partitionByRegion: true,
		});
		const compiled = compilePzrTargetUrls(input);
		expect(compiled).toHaveLength(14);
		expect(compiled[0]).toContain('https://www.pracezarohem.cz/backend-api/web/search/for_web');
	});

	it('rejects unallowlisted HTTP redirects, DNS-rebinding to private IPs, and payloads > 2 MB', async () => {
		// 1. Unallowlisted redirect
		const redirectExit = await Effect.runPromiseExit(
			fetchPzrSearchPageEffect(
				{ start: 0, limit: 10 },
				{
					dnsLookup: publicDns,
					fetchImpl: async () =>
						new Response(null, {
							status: 302,
							headers: { location: 'https://attacker.example.org/steal' },
						}),
				},
			).pipe(Effect.provide(fastRateLimiterLayer)),
		);
		expect(redirectExit._tag).toBe('Failure');

		// 2. DNS rebinding to 127.0.0.1
		const rebindExit = await Effect.runPromiseExit(
			fetchPzrAdvertDetailEffect('PZR-390990', {
				dnsLookup: privateDns,
				fetchImpl: async () => new Response(JSON.stringify({ id: 'PZR-390990' }), { status: 200 }),
			}).pipe(Effect.provide(fastRateLimiterLayer)),
		);
		expect(rebindExit._tag).toBe('Failure');

		// 3. Response > 2 MB
		const hugeBody = 'a'.repeat(2 * 1024 * 1024 + 64);
		const sizeExit = await Effect.runPromiseExit(
			fetchPzrAutocompleteEffect('Praha', {
				dnsLookup: publicDns,
				fetchImpl: async () =>
					new Response(hugeBody, {
						status: 200,
						headers: { 'content-length': String(hugeBody.length) },
					}),
			}).pipe(Effect.provide(fastRateLimiterLayer)),
		);
		expect(sizeExit._tag).toBe('Failure');
	});

	it('fetches search, detail, autocomplete, and gis_navigator endpoints through injectable transport', async () => {
		const transport = {
			dnsLookup: publicDns,
			fetchImpl: async (url: string) => {
				if (url.includes('/address/autocomplete')) {
					return new Response(JSON.stringify([{ label: 'Praha', lat: 50.0755, lon: 14.4378 }]), {
						status: 200,
					});
				}
				if (url.includes('/for_web_gis_navigator')) {
					return new Response(JSON.stringify({ count: 120, regions: [] }), { status: 200 });
				}
				if (url.includes('/adverts/PZR-390990')) {
					return new Response(
						JSON.stringify({ id: 'PZR-390990', title: 'Skladník', company: 'Logistika s.r.o.' }),
						{ status: 200 },
					);
				}
				return new Response(JSON.stringify({ adverts: [], adverts_count: 0, numFound: 0 }), {
					status: 200,
				});
			},
		};

		const search = await Effect.runPromise(
			fetchPzrSearchPageEffect({ start: 0, limit: 10 }, transport).pipe(
				Effect.provide(fastRateLimiterLayer),
			),
		);
		expect(search.numFound).toBe(0);

		const detail = await Effect.runPromise(
			fetchPzrAdvertDetailEffect('PZR-390990', transport).pipe(
				Effect.provide(fastRateLimiterLayer),
			),
		);
		expect(detail.id).toBe('PZR-390990');

		const auto = await Effect.runPromise(
			fetchPzrAutocompleteEffect('Praha', transport).pipe(Effect.provide(fastRateLimiterLayer)),
		);
		expect(auto).toHaveLength(1);

		const gis = await Effect.runPromise(
			fetchPzrGisNavigatorEffect({ lat: 50.0755, lon: 14.4378, radiusKm: 20 }, transport).pipe(
				Effect.provide(fastRateLimiterLayer),
			),
		);
		expect(gis.count).toBe(120);
	});
});
