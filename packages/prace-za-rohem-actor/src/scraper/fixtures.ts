import type {
	PzrAdvertDetail,
	PzrHttpTransport,
	PzrSearchAdvert,
	PzrSearchResponse,
} from './apiClient.ts';
import { normalizeCompanyCacheKey } from './enrichers.ts';

// Recorded, deterministic Práce za Rohem fixtures mirroring verified live payload shapes (#3).
export const FIXTURE_PZR_SEARCH_ADVERTS: readonly PzrSearchAdvert[] = [
	{
		id: 'PZR-390990',
		title: 'Skladník / Operátor skladu (ranní směna)',
		company: 'Logistika Bohemia s.r.o.',
		'personal-agency': false,
		logo_list_url: 'https://www.pracezarohem.cz/logos/logistika-bohemia.png',
		salary: '38 000 – 45 000 Kč / měsíc',
		atmoskop: {
			employer_satisfaction: 84,
			number_of_reviews: 19,
			stars: 4.2,
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10001',
		},
		location: {
			place: 'Praha 9',
			'place-detail': 'Horní Počernice, Praha 9',
			coords: ['50.1123', '14.6184'],
			distance: 4.5,
			'distance-str': '4,5 km',
		},
		valid: true,
		'valid-start': Math.floor(Date.parse('2026-12-01T08:00:00.000Z') / 1000),
		'valid-end': Math.floor(Date.parse('2026-12-31T23:59:59.000Z') / 1000),
		'age-group-str': 'Před 2 dny',
		'expiration-group-str': 'Končí za 28 dní',
		'topped-pzr': true,
	},
	{
		id: 'PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde',
		title: 'Řidič dodávky B – rozvoz zboží',
		company: 'Moravia Express a.s.',
		'personal-agency': false,
		logo_list_url: null,
		salary: '42 000 – 50 000 Kč / měsíc',
		atmoskop: {
			employer_satisfaction: 78,
			number_of_reviews: 12,
			stars: 3.9,
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10002',
		},
		location: {
			place: 'Brno',
			'place-detail': 'Brno-Slatina',
			coords: ['49.1801', '16.6822'],
			distance: 7.2,
			'distance-str': '7,2 km',
		},
		valid: true,
		'valid-start': Math.floor(Date.parse('2026-11-30T10:00:00.000Z') / 1000),
		'valid-end': Math.floor(Date.parse('2026-12-30T23:59:59.000Z') / 1000),
		'age-group-str': 'Před 3 dny',
		'expiration-group-str': 'Končí za 27 dní',
		'topped-pzr': false,
	},
	{
		id: 'PROF-fa16f768-bfe1-467c-a782-8e8e3b55b13d',
		title: 'Operátor výroby – montáž komponentů',
		company: 'Agentura Práce Plus s.r.o.',
		'personal-agency': true,
		logo_list_url: null,
		salary: '210 Kč / hodina',
		atmoskop: null,
		location: {
			place: 'Plzeň',
			'place-detail': 'Borská pole, Plzeň',
			coords: ['49.7267', '13.3389'],
			distance: 3.1,
			'distance-str': '3,1 km',
		},
		valid: true,
		'valid-start': Math.floor(Date.parse('2026-11-29T09:00:00.000Z') / 1000),
		'valid-end': Math.floor(Date.parse('2026-12-29T23:59:59.000Z') / 1000),
		'age-group-str': 'Před 4 dny',
		'expiration-group-str': 'Končí za 26 dní',
		'topped-pzr': false,
	},
	{
		id: 'PZR-390999',
		title: 'Technik údržby budov',
		company: 'Facility CZ s.r.o.',
		'personal-agency': false,
		logo_list_url: null,
		salary: '44 000 Kč / měsíc',
		atmoskop: {
			employer_satisfaction: 91,
			number_of_reviews: 44,
			stars: 4.6,
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/10004',
		},
		location: {
			place: 'Ostrava',
			'place-detail': 'Ostrava-Poruba',
			coords: ['49.8346', '18.1651'],
			distance: 5.0,
			'distance-str': '5 km',
		},
		valid: true,
		'valid-start': Math.floor(Date.parse('2026-10-01T08:00:00.000Z') / 1000),
		'valid-end': Math.floor(Date.parse('2026-12-20T23:59:59.000Z') / 1000),
		'age-group-str': 'Před 2 měsíci',
		'expiration-group-str': 'Končí za 17 dní',
		'topped-pzr': false,
	},
];

export const FIXTURE_PZR_DETAILS: Readonly<Record<string, PzrAdvertDetail>> = {
	'PZR-390990': {
		id: 'PZR-390990',
		title: 'Skladník / Operátor skladu (ranní směna)',
		company: 'Logistika Bohemia s.r.o.',
		'company-web': 'https://www.logistikabohemia.cz',
		desc: '<p>Hledáme <strong>spolehlivého skladníka</strong> do moderního logistického centra v Horních Počernicích.</p><p>Napište na nabor@logistikabohemia.cz nebo volejte +420 777 123 456.</p>',
		desc_short: 'Moderní sklad v Praze 9, ranní směna, stravenkový paušál.',
		'desc-fields': {
			'job-properties': [
				{ label: 'Typ úvazku', value: 'Plný úvazek' },
				{ label: 'Požadované vzdělání', value: 'Výuční list' },
			],
		},
		'cv-required': false,
		'reply-method': 'form',
		recruiter: {
			name: 'Jana Nováková',
			email: 'jana.novakova@logistikabohemia.cz',
			phone: '+420 602 987 654',
			initials: 'JN',
		},
	},
	'PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde': {
		id: 'PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde',
		title: 'Řidič dodávky B – rozvoz zboží',
		company: 'Moravia Express a.s.',
		'company-web': 'https://www.moraviaexpress.cz',
		desc: '<p>Pravidelné trasy po Jihomoravském kraji, služební vůz a telefon.</p>',
		desc_short: 'Řidič sk. B v Brně, návrat každý den domů.',
		'desc-fields': {
			'job-properties': [
				{ label: 'Typ úvazku', value: 'Plný úvazek' },
				{ label: 'Požadované vzdělání', value: 'Středoškolské s maturitou' },
			],
		},
		'cv-required': true,
		'reply-method': 'form',
		recruiter: {
			name: 'Petr Svoboda',
			email: 'svoboda@moraviaexpress.cz',
			phone: '+420 731 444 555',
			initials: 'PS',
		},
	},
	'PROF-fa16f768-bfe1-467c-a782-8e8e3b55b13d': {
		id: 'PROF-fa16f768-bfe1-467c-a782-8e8e3b55b13d',
		title: 'Operátor výroby – montáž komponentů',
		company: 'Agentura Práce Plus s.r.o.',
		'salary-info': '210 Kč / hodina + příplatky',
		desc: '<p>Směnný provoz v Plzni, nástup ihned.</p>',
		desc_short: 'Montáž lehkých dílů, vhodné i pro absolventy.',
		'desc-fields': {
			'job-properties': [
				{ label: 'Typ úvazku', value: 'Brigáda' },
				{ label: 'Požadované vzdělání', value: 'Základní' },
			],
		},
		'cv-required': false,
		'reply-method': 'form',
		recruiter: null,
	},
	'PZR-390999': {
		id: 'PZR-390999',
		title: 'Technik údržby budov',
		company: 'Facility CZ s.r.o.',
		'company-web': 'https://www.facilitycz.cz',
		desc: '<p>Preventivní údržba administrativních budov v Ostravě.</p>',
		desc_short: 'Stabilní práce na HPP, 5 týdnů dovolené.',
		'desc-fields': {
			'job-properties': [
				{ label: 'Typ úvazku', value: 'Plný úvazek' },
				{ label: 'Požadované vzdělání', value: 'Středoškolské s maturitou' },
			],
		},
		'cv-required': true,
		'reply-method': 'form',
		recruiter: {
			name: 'Eva Dvořáková',
			email: 'eva@facilitycz.cz',
			phone: null,
			initials: 'ED',
		},
	},
};

export const FIXTURE_ARES_COMPANIES: Readonly<
	Record<
		string,
		{
			readonly ico: string;
			readonly obchodniJmeno: string;
			readonly pravniForma: string;
			readonly sidlo: { readonly textovaAdresa: string };
			readonly czNace: readonly string[];
		}
	>
> = {
	'logistika bohemia s r o': {
		ico: '27074358',
		obchodniJmeno: 'Logistika Bohemia s.r.o.',
		pravniForma: '112',
		sidlo: { textovaAdresa: 'Do Čertous 2622/14, Horní Počernice, 193 00 Praha 9' },
		czNace: ['52100', '49410'],
	},
	'moravia express a s': {
		ico: '25568912',
		obchodniJmeno: 'Moravia Express a.s.',
		pravniForma: '121',
		sidlo: { textovaAdresa: 'Tuřanka 1222/115, Slatina, 627 00 Brno' },
		czNace: ['49410'],
	},
	'facility cz s r o': {
		ico: '28612345',
		obchodniJmeno: 'Facility CZ s.r.o.',
		pravniForma: '112',
		sidlo: { textovaAdresa: 'Hlavní třída 702/102, Poruba, 708 00 Ostrava' },
		czNace: ['81100'],
	},
};

export const FIXTURE_ATMOSKOP_HTML: Readonly<Record<string, string>> = {
	'/nazory-na-zamestnavatele/10001': `<!doctype html><html lang="cs"><body>
		<div data-atmoskop-score="84" data-review-count="19">84 %</div>
		<ul>
			<li data-subscore-label="Mzda a benefity" data-subscore-value="82">82 %</li>
			<li data-subscore-label="Pracovní atmosféra" data-subscore-value="88">88 %</li>
		</ul>
	</body></html>`,
	'/nazory-na-zamestnavatele/10002': `<!doctype html><html lang="cs"><body>
		<div data-atmoskop-score="78" data-review-count="12">78 %</div>
		<ul>
			<li data-subscore-label="Mzda a benefity" data-subscore-value="76">76 %</li>
			<li data-subscore-label="Pracovní atmosféra" data-subscore-value="80">80 %</li>
		</ul>
	</body></html>`,
	'/nazory-na-zamestnavatele/10004': `<!doctype html><html lang="cs"><body>
		<div data-atmoskop-score="91" data-review-count="44">91 %</div>
		<ul>
			<li data-subscore-label="Mzda a benefity" data-subscore-value="90">90 %</li>
			<li data-subscore-label="Pracovní atmosféra" data-subscore-value="93">93 %</li>
		</ul>
	</body></html>`,
};

export function makeFixturePzrHttpTransport(): PzrHttpTransport {
	return {
		dnsLookup: async () => [{ address: '185.10.20.30', family: 4 }],
		fetchImpl: async (rawUrl: string, init?: RequestInit) => {
			const parsed = new URL(rawUrl);

			if (parsed.hostname === 'ares.gov.cz') {
				let queryName = '';
				if (typeof init?.body === 'string') {
					try {
						const parsedBody = JSON.parse(init.body) as { obchodniJmeno?: string };
						queryName = parsedBody.obchodniJmeno ?? '';
					} catch {
						queryName = '';
					}
				}
				const matched = FIXTURE_ARES_COMPANIES[normalizeCompanyCacheKey(queryName)];
				return new Response(
					JSON.stringify({
						pocetCelkem: matched ? 1 : 0,
						ekonomickeSubjekty: matched ? [matched] : [],
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } },
				);
			}

			if (parsed.hostname === 'www.atmoskop.cz' || parsed.hostname === 'atmoskop.cz') {
				const html = FIXTURE_ATMOSKOP_HTML[parsed.pathname];
				if (!html) {
					return new Response('Not found', { status: 404 });
				}
				return new Response(html, {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' },
				});
			}

			if (parsed.pathname.startsWith('/backend-api/web/adverts/')) {
				const jobId = decodeURIComponent(parsed.pathname.replace('/backend-api/web/adverts/', ''));
				const detail = FIXTURE_PZR_DETAILS[jobId];
				if (!detail) {
					return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
				}
				return new Response(JSON.stringify(detail), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				});
			}

			if (parsed.pathname === '/backend-api/web/address/autocomplete') {
				const text = (parsed.searchParams.get('text') ?? '').trim().toLowerCase();
				const suggestions = [
					{
						label: 'Praha, Hlavní město Praha',
						city: 'Praha',
						coords: [50.0755, 14.4378],
						addressType: 'city',
					},
					{
						label: 'Brno, okres Brno-město',
						city: 'Brno',
						coords: [49.1951, 16.6068],
						addressType: 'city',
					},
					{
						label: 'Ostrava, okres Ostrava-město',
						city: 'Ostrava',
						coords: [49.8209, 18.2625],
						addressType: 'city',
					},
				];
				const matched = text
					? suggestions.filter(
							(item) =>
								item.city.toLowerCase().includes(text) || item.label.toLowerCase().includes(text),
						)
					: suggestions;
				return new Response(JSON.stringify(matched), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				});
			}

			if (parsed.pathname === '/backend-api/search/for_web_gis_navigator') {
				return new Response(
					JSON.stringify({ count: FIXTURE_PZR_SEARCH_ADVERTS.length, regions: [] }),
					{ status: 200, headers: { 'content-type': 'application/json' } },
				);
			}

			const start = Number.parseInt(parsed.searchParams.get('start') ?? '0', 10);
			const limit = Number.parseInt(parsed.searchParams.get('limit') ?? '50', 10);
			const slice = FIXTURE_PZR_SEARCH_ADVERTS.slice(start, start + limit);

			const payload: PzrSearchResponse = {
				adverts: slice,
				adverts_count: slice.length,
				numFound: FIXTURE_PZR_SEARCH_ADVERTS.length,
				prettyUrl: '/nabidky',
			};
			return new Response(JSON.stringify(payload), {
				status: 200,
				headers: { 'content-type': 'application/json' },
			});
		},
	};
}
