import { describe, expect, it } from 'vite-plus/test';
import type { PzrAdvertDetail, PzrSearchAdvert } from './apiClient.ts';
import { normalizePzrJobRecord, parsePzrSalary } from './normalizer.ts';

const sampleSearch: PzrSearchAdvert = {
	id: 'PZR-390990',
	title: 'Skladník / Operátor skladu',
	company: 'Logistika Bohemia s.r.o.',
	'personal-agency': false,
	logo_list_url: 'https://www.pracezarohem.cz/logos/logistika.png',
	salary: '38 000 – 45 000 Kč / měsíc',
	atmoskop: {
		employer_satisfaction: 84,
		number_of_reviews: 19,
		stars: 4.2,
		url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/12345',
	},
	location: {
		place: 'Praha 9',
		'place-detail': 'Horní Počernice, Praha 9',
		coords: ['50.1123', '14.6184'],
		distance: 4.5,
		'distance-str': '4,5 km',
	},
	valid: true,
	'valid-start': 1_764_000_000,
	'valid-end': 1_766_592_000,
	'age-group-str': 'Před 2 dny',
	'expiration-group-str': 'Končí za 28 dní',
	'topped-pzr': true,
};

const sampleDetail: PzrAdvertDetail = {
	id: 'PZR-390990',
	title: 'Skladník / Operátor skladu',
	company: 'Logistika Bohemia s.r.o.',
	'company-web': 'https://www.logistikabohemia.cz',
	desc: '<p>Hledáme <strong>spolehlivého</strong> kolegu.</p><script>alert(1)</script><p>Pište na hr@logistikabohemia.cz nebo volejte +420 777 123 456.</p>',
	desc_short: 'Práce ve skladu v Praze 9. Kontakt: hr@logistikabohemia.cz',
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
};

describe('Práce za Rohem normalizer & PII redaction', () => {
	it('parses Czech monthly and hourly salary strings', () => {
		expect(parsePzrSalary('38 000 – 45 000 Kč / měsíc')).toEqual({
			min: 38000,
			max: 45000,
			currency: 'CZK',
			period: 'month',
		});
		expect(parsePzrSalary('220 Kč / hodina')).toEqual({
			min: 220,
			max: 220,
			currency: 'CZK',
			period: 'hour',
		});
	});

	it('strips HTML/script blocks and guarantees zero recruiter PII when extractContacts=false while preserving native Atmoskop summary', () => {
		const record = normalizePzrJobRecord({
			search: sampleSearch,
			detail: sampleDetail,
			extractContacts: false,
			scrapedAt: '2026-12-03T10:00:00.000Z',
			sourceQuery: 'skladník',
			sourceRegion: 'hlavni-mesto-praha',
		});

		expect(record.jobId).toBe('PZR-390990');
		expect(record.canonicalUrl).toBe('https://www.pracezarohem.cz/dl/jd/PZR-390990');
		expect(record.contactName).toBeNull();
		expect(record.contactEmails).toEqual([]);
		expect(record.contactPhones).toEqual([]);
		expect(record.descriptionText).toContain('spolehlivého');
		expect(record.descriptionText).toContain('[redacted]');
		expect(record.descriptionText).not.toContain('hr@logistikabohemia.cz');
		expect(record.descriptionText).not.toContain('777 123 456');
		expect(record.descriptionText).not.toContain('<p>');
		expect(record.descriptionText).not.toContain('alert(1)');
		expect(record.descriptionShort).not.toContain('hr@logistikabohemia.cz');
		expect(JSON.stringify(record)).not.toContain('Jana Nováková');
		expect(JSON.stringify(record)).not.toContain('jana.novakova@logistikabohemia.cz');
		expect(JSON.stringify(record)).not.toContain('602 987 654');

		// Native Atmoskop summary is always mapped free
		expect(record.atmoskop).toEqual({
			employerSatisfaction: 84,
			numberOfReviews: 19,
			stars: 4.2,
			url: 'https://www.atmoskop.cz/nazory-na-zamestnavatele/12345',
		});
		expect(record.employmentTypes).toEqual(['full-time']);
		expect(record.requiredEducation).toBe('apprenticeship');
		expect(record.latitude).toBeCloseTo(50.1123, 4);
		expect(record.longitude).toBeCloseTo(14.6184, 4);
	});

	it('populates contactName, contactEmails, and contactPhones when extractContacts=true', () => {
		const record = normalizePzrJobRecord({
			search: sampleSearch,
			detail: sampleDetail,
			extractContacts: true,
			scrapedAt: '2026-12-03T10:00:00.000Z',
		});

		expect(record.contactName).toBe('Jana Nováková');
		expect(record.contactEmails).toEqual([
			'jana.novakova@logistikabohemia.cz',
			'hr@logistikabohemia.cz',
		]);
		expect(record.contactPhones).toEqual(['+420 602 987 654', '+420 777 123 456']);
		expect(record.descriptionText).toContain('hr@logistikabohemia.cz');
	});

	it('preserves search.location distance and place fields when detail.location has null/empty values', () => {
		const detailWithNullDistance: PzrAdvertDetail = {
			...sampleDetail,
			location: {
				place: '',
				'place-detail': undefined,
				coords: undefined,
				distance: null,
				'distance-str': null,
			},
		};

		const merged = normalizePzrJobRecord({
			search: sampleSearch,
			detail: detailWithNullDistance,
			extractContacts: false,
			scrapedAt: '2026-12-03T10:00:00.000Z',
		});

		expect(merged.location).toBe('Praha 9');
		expect(merged.locationDetail).toBe('Horní Počernice, Praha 9');
		expect(merged.latitude).toBeCloseTo(50.1123, 4);
		expect(merged.longitude).toBeCloseTo(14.6184, 4);
		expect(merged.distanceKm).toBe(4.5);
		expect(merged.distanceLabel).toBe('4,5 km');

		const detailWithStreetAndNullDistance: PzrAdvertDetail = {
			...sampleDetail,
			location: {
				place: 'Praha 9 – Horní Počernice',
				'place-detail': 'Do Čertous 2622/14, Praha 9',
				coords: ['50.1125', '14.6190'],
				distance: null,
				'distance-str': null,
			},
		};

		const enriched = normalizePzrJobRecord({
			search: sampleSearch,
			detail: detailWithStreetAndNullDistance,
			extractContacts: false,
			scrapedAt: '2026-12-03T10:00:00.000Z',
		});

		expect(enriched.location).toBe('Praha 9 – Horní Počernice');
		expect(enriched.locationDetail).toBe('Do Čertous 2622/14, Praha 9');
		expect(enriched.distanceKm).toBe(4.5);
		expect(enriched.distanceLabel).toBe('4,5 km');
	});

	it('strips dangling trailing hyphens/dashes from location and locationDetail when no municipal part is available', () => {
		const cases = [
			{
				rawPlace: 'Brno-',
				rawPlaceDetail: 'Brno-',
				detailLabel: 'Brno',
				expectedLocation: 'Brno',
				expectedDetail: 'Brno',
			},
			{
				rawPlace: 'Brno - ',
				rawPlaceDetail: 'Brno - ',
				detailLabel: undefined,
				expectedLocation: 'Brno',
				expectedDetail: 'Brno',
			},
			{
				rawPlace: 'Praha-',
				rawPlaceDetail: undefined,
				detailLabel: undefined,
				expectedLocation: 'Praha',
				expectedDetail: null,
			},
			{
				rawPlace: 'Ostrava–',
				rawPlaceDetail: 'Ostrava–',
				detailLabel: 'Ostrava',
				expectedLocation: 'Ostrava',
				expectedDetail: 'Ostrava',
			},
			{
				rawPlace: '',
				rawPlaceDetail: '-',
				detailLabel: 'Jihomoravský',
				expectedLocation: 'Jihomoravský',
				expectedDetail: 'Jihomoravský',
			},
		] as const;

		for (const testCase of cases) {
			const record = normalizePzrJobRecord({
				search: {
					...sampleSearch,
					location: {
						place: testCase.rawPlace,
						'place-detail': testCase.rawPlaceDetail,
						coords: ['49.191864', '16.611086'],
						distance: 0.476,
						'distance-str': 'Za rohem',
					},
				},
				detail: testCase.detailLabel
					? {
							...sampleDetail,
							location: {
								label: testCase.detailLabel,
								coords: ['49.191864', '16.611086'],
								distance: null,
								'distance-str': null,
							},
						}
					: null,
				extractContacts: false,
				scrapedAt: '2026-12-03T10:00:00.000Z',
			});

			expect(record.location).toBe(testCase.expectedLocation);
			expect(record.locationDetail).toBe(testCase.expectedDetail);
		}
	});

	it('recovers <City>-<MunicipalPart> when raw place has a trailing hyphen and another field carries the municipal part', () => {
		const fromPlaceDetail = normalizePzrJobRecord({
			search: {
				...sampleSearch,
				location: {
					place: 'Brno-',
					'place-detail': 'Koliště 13, Brno-Staré Brno',
					coords: ['49.1951', '16.6068'],
				},
			},
			detail: null,
			extractContacts: false,
			scrapedAt: '2026-12-03T10:00:00.000Z',
		});
		expect(fromPlaceDetail.location).toBe('Brno-Staré Brno');
		expect(fromPlaceDetail.locationDetail).toBe('Koliště 13, Brno-Staré Brno');

		const fromDetailLabel = normalizePzrJobRecord({
			search: {
				...sampleSearch,
				location: {
					place: 'Brno-',
					'place-detail': 'Brno-',
					coords: ['49.1951', '16.6068'],
				},
			},
			detail: {
				...sampleDetail,
				location: {
					label: 'Brno-Staré Brno',
					coords: ['49.1951', '16.6068'],
				},
			},
			extractContacts: false,
			scrapedAt: '2026-12-03T10:00:00.000Z',
		});
		expect(fromDetailLabel.location).toBe('Brno-Staré Brno');
		expect(fromDetailLabel.locationDetail).toBe('Brno-Staré Brno');
	});

	it('preserves valid hyphenated municipal names and standalone city names intact', () => {
		for (const validName of [
			'Brno-Staré Brno',
			'Brno-venkov',
			'Praha-Vinohrady',
			'Frýdek-Místek',
			'Brno',
		]) {
			const record = normalizePzrJobRecord({
				search: {
					...sampleSearch,
					location: {
						place: validName,
						'place-detail': validName,
						coords: ['49.1951', '16.6068'],
					},
				},
				detail: null,
				extractContacts: false,
				scrapedAt: '2026-12-03T10:00:00.000Z',
			});

			expect(record.location).toBe(validName);
			expect(record.locationDetail).toBe(validName);
		}
	});
});
