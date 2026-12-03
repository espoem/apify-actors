import { describe, expect, it } from 'vite-plus/test';
import {
	DEFAULT_PZR_ACTOR_INPUT,
	PZR_PPE_EVENTS,
	parsePraceZaRohemInput,
	parsePraceZaRohemInputEffect,
} from './contracts.ts';
import {
	PZR_MAX_OFFSET_CEILING,
	PZR_REGION_COUNT,
	canAcceptRecord,
	canAdvanceOffset,
	canAdvanceRegion,
	canCommitChargedRecord,
	canEmitRecruiterPii,
	canReserveCharge,
	canReserveEnrichment,
} from './invariants.ts';
import { Effect } from 'effect';

describe('Práce za Rohem contracts & invariants', () => {
	it('parses defaults with extractContacts=false, includeCompanyInfo=false, includeEmployerRating=false', () => {
		const parsed = parsePraceZaRohemInput({});
		expect(parsed.extractContacts).toBe(false);
		expect(parsed.includeDetails).toBe(true);
		expect(parsed.includeCompanyInfo).toBe(false);
		expect(parsed.includeEmployerRating).toBe(false);
		expect(parsed.partitionByRegion).toBe(false);
		expect(parsed.maxConcurrency).toBe(4);
		expect(parsed.requestDelayMs).toBe(500);
		expect(parsed.radiusKm).toBe(20);
		expect(parsed.salaryPeriod).toBe('month');
		expect(parsed.sortBy).toBe('time');
		expect(parsed).toEqual(DEFAULT_PZR_ACTOR_INPUT);
	});

	it('auto-enables includeDetails when extractContacts is true even if includeDetails is false', () => {
		const parsed = parsePraceZaRohemInput({
			includeDetails: false,
			extractContacts: true,
		});
		expect(parsed.extractContacts).toBe(true);
		expect(parsed.includeDetails).toBe(true);
	});

	it('normalizes startUrls from strings and { url } objects and trims whitespace', () => {
		const parsed = parsePraceZaRohemInput({
			startUrls: [
				' https://www.pracezarohem.cz/nabidky/praha ',
				{ url: 'https://www.pracezarohem.cz/dl/jd/PZR-390990' },
			],
			searchQueries: [' skladník ', ''],
			excludeKeywords: [' brigáda '],
		});
		expect(parsed.startUrls).toEqual([
			'https://www.pracezarohem.cz/nabidky/praha',
			'https://www.pracezarohem.cz/dl/jd/PZR-390990',
		]);
		expect(parsed.searchQueries).toEqual(['skladník']);
		expect(parsed.excludeKeywords).toEqual(['brigáda']);
	});

	it('rejects out-of-range radiusKm, invalid employmentTypes, and malformed input via Effect error channel', async () => {
		const exit = await Effect.runPromiseExit(
			parsePraceZaRohemInputEffect({
				radiusKm: 250,
				employmentTypes: ['invalid-type'],
			}),
		);
		expect(exit._tag).toBe('Failure');
	});

	it('exposes stable PPE event names', () => {
		expect(PZR_PPE_EVENTS).toEqual({
			ACTOR_START: 'actor-start',
			JOB_LISTING: 'job-listing',
			COMPANY_INFO: 'company-info',
			EMPLOYER_RATING: 'employer-rating',
		});
	});

	it('enforces production invariant guards for pagination ceiling, region partitioning, PII, and charging', () => {
		expect(PZR_MAX_OFFSET_CEILING).toBe(5000);
		expect(PZR_REGION_COUNT).toBe(14);
		expect(canAdvanceOffset(4950, 50, 5000, 10, 100, false)).toBe(true);
		expect(canAdvanceOffset(5000, 50, 5000, 10, 100, false)).toBe(false);
		expect(canAdvanceOffset(0, 50, 5000, 100, 100, false)).toBe(false);
		expect(canAdvanceOffset(0, 50, 5000, 10, 100, true)).toBe(false);

		expect(canAdvanceRegion(false, 0, 14, 10, 100, false)).toBe(false);
		expect(canAdvanceRegion(true, 12, 14, 10, 100, false)).toBe(true);
		expect(canAdvanceRegion(true, 13, 14, 10, 100, false)).toBe(false);

		expect(canEmitRecruiterPii(false)).toBe(false);
		expect(canEmitRecruiterPii(true)).toBe(true);

		expect(canAcceptRecord(5, 10, false)).toBe(true);
		expect(canReserveCharge(1, 1, 2)).toBe(true);
		expect(canCommitChargedRecord(1, false)).toBe(true);

		expect(canReserveEnrichment(false, false, false)).toBe(false);
		expect(canReserveEnrichment(true, true, false)).toBe(false);
		expect(canReserveEnrichment(true, false, true)).toBe(false);
		expect(canReserveEnrichment(true, false, false)).toBe(true);
	});
});
