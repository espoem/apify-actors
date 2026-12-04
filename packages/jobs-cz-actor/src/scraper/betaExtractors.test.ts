import { describe, expect, it } from 'vite-plus/test';
import { composeNormalizedJobRecord, extractJobDetail, extractSearchPage } from './extractors.ts';
import { createBetaFixtures, createDeterministicFixtures } from './fixtures.ts';

describe('beta.jobs.cz Search & Detail Extractors', () => {
	it('extracts Czech beta.jobs.cz search cards, pagination, totalCountHint, and RSC timestamps', () => {
		const fixtures = createBetaFixtures();
		const res = extractSearchPage(fixtures.searchPages.cs[0], 'https://beta.jobs.cz/prace/brno/');

		expect(res.languageMutation).toBe('cs');
		expect(res.totalCountHint).toBe(1573);
		expect(res.nextPageUrl).toBe('https://beta.jobs.cz/prace/brno/?page=2');
		expect(res.cards).toHaveLength(3);

		// Card 1: standard /nabidka/<uuid>/ with displayMode: "NO" in RSC
		expect(res.cards[0]).toEqual({
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
			title: 'Mistr strojírenské precizní výroby',
			company: 'People Consulting s.r.o.',
			location: 'Brno',
			detailUrl: 'https://beta.jobs.cz/nabidka/31981291-2ae7-4a9c-8799-4bad43e05044/?rps=2233',
			salaryRaw: null,
			publishedRelativeRaw: '2026-12-04T09:48:07+01:00',
			languageMutation: 'cs',
			tags: ['Plný úvazek'],
		});

		// Card 2: company profile /firma/.../nabidka/<uuid>/ with salary, work-mode highlight, and Atmoskop ignored
		expect(res.cards[1]).toEqual({
			jobId: '9c76c9cc-c586-4604-bb4f-63dc3f4e50ef',
			title: 'Softwarový specialista/tka pro výrobní automatizaci',
			company: 'B:TECH, a.s.',
			location: 'Brno-Trnitá + 1 další lokalita',
			detailUrl:
				'https://beta.jobs.cz/firma/8xnnde-b-tech-a-s/nabidka/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/?rps=2233',
			salaryRaw: '40 000 – 65 000 Kč/měsíc',
			publishedRelativeRaw: '2026-12-04T09:46:27+01:00',
			languageMutation: 'cs',
			tags: ['Plný úvazek', 'Možnost práce z domova'],
		});

		// Card 3: Capybara /pd/<id>?originJobAdUuid=<uuid> keeps advert UUID without RSC entry
		expect(res.cards[2]).toEqual({
			jobId: 'b649b490-411f-4b72-9bc8-b363eb82e81b',
			title: 'SAP FI/CO Consultant (Praha / Brno)',
			company: 'Aricoma',
			location: 'Brno',
			detailUrl:
				'https://aricoma.jobs.cz/pd/2001513113?originJobAdUuid=b649b490-411f-4b72-9bc8-b363eb82e81b&rps=2233',
			salaryRaw: null,
			publishedRelativeRaw: 'Dnešní nabídka',
			languageMutation: 'cs',
			tags: ['Plný úvazek', 'Možnost práce z domova'],
		});
	});

	it('extracts English beta.jobs.cz search cards, pagination, and EN metadata labels', () => {
		const fixtures = createBetaFixtures();
		const res = extractSearchPage(fixtures.searchPages.en[0], 'https://beta.jobs.cz/en/jobs/brno/');

		expect(res.languageMutation).toBe('en');
		expect(res.totalCountHint).toBe(1573);
		expect(res.nextPageUrl).toBe('https://beta.jobs.cz/en/jobs/brno/?page=2');
		expect(res.cards).toHaveLength(2);

		expect(res.cards[0]).toEqual({
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
			title: 'Precision Manufacturing Supervisor',
			company: 'People Consulting s.r.o.',
			location: 'Brno',
			detailUrl: 'https://beta.jobs.cz/en/work/31981291-2ae7-4a9c-8799-4bad43e05044/?rps=2233',
			salaryRaw: null,
			publishedRelativeRaw: '2026-12-04T09:48:07+01:00',
			languageMutation: 'en',
			tags: ['Full time'],
		});

		expect(res.cards[1]).toEqual({
			jobId: '9c76c9cc-c586-4604-bb4f-63dc3f4e50ef',
			title: 'Industrial Automation Software Specialist',
			company: 'B:TECH, a.s.',
			location: 'Brno-Trnitá + 1 additional location',
			detailUrl:
				'https://beta.jobs.cz/en/company-profile/8xnnde-b-tech-a-s/job/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/?rps=2233',
			salaryRaw: '40 000 – 65 000 CZK/month',
			publishedRelativeRaw: '2026-12-04T09:46:27+01:00',
			languageMutation: 'en',
			tags: ['Full time', 'Option to work from home'],
		});
	});

	it('falls back to Next.js RSC currentPageItems when DOM search cards are absent', () => {
		const rscOnlyPayload = JSON.stringify({
			totalItems: 42,
			currentPageItems: [
				{
					metadata: {
						advertId: '11111111-2222-3333-4444-555555555555',
						publishedAt: '2026-12-04T08:00:00+01:00',
					},
					advert: {
						title: 'TypeScript Backend Engineer',
						language: 'en',
						jobTypes: { types: ['FULL_TIME'] },
						workLocation: { places: [{ label: 'Praha' }], type: 'REMOTE' },
						salary: {
							min: 90000,
							max: 130000,
							currency: 'CZK',
							period: 'MONTH',
							displayMode: 'YES',
						},
					},
					company: { publicName: 'Acme Tech s.r.o.' },
				},
			],
		});
		const html = `<!doctype html><html lang="en"><body><script>self.__next_f.push(${JSON.stringify([1, `31:["$L1",null,${rscOnlyPayload}]\n`])})</script></body></html>`;

		const res = extractSearchPage(html, 'https://beta.jobs.cz/en/jobs/praha/');
		expect(res.totalCountHint).toBe(42);
		expect(res.cards).toHaveLength(1);
		expect(res.cards[0]).toEqual({
			jobId: '11111111-2222-3333-4444-555555555555',
			title: 'TypeScript Backend Engineer',
			company: 'Acme Tech s.r.o.',
			location: 'Praha',
			detailUrl: 'https://beta.jobs.cz/en/work/11111111-2222-3333-4444-555555555555/',
			salaryRaw: '90000 – 130000 CZK / month',
			publishedRelativeRaw: '2026-12-04T08:00:00+01:00',
			languageMutation: 'en',
			tags: ['Full-time', 'Remote'],
		});
	});

	it('extracts Czech beta.jobs.cz detail pages with clean company, multi-location, lowercase categories, benefits, and reply button', () => {
		const fixtures = createBetaFixtures();
		const csSearch = extractSearchPage(
			fixtures.searchPages.cs[0],
			'https://beta.jobs.cz/prace/brno/',
		);
		const detailUrl =
			'https://beta.jobs.cz/firma/8xnnde-b-tech-a-s/nabidka/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/';
		const fixedNow = Date.UTC(2026, 11, 4, 10, 0, 0);

		const draft = extractJobDetail(fixtures.detailPages[detailUrl], detailUrl, {
			cardFallback: csSearch.cards[1],
			extractContacts: true,
			nowMs: fixedNow,
		});
		const record = composeNormalizedJobRecord(draft, new Date(fixedNow).toISOString());

		expect(record.jobId).toBe('9c76c9cc-c586-4604-bb4f-63dc3f4e50ef');
		expect(record.languageMutation).toBe('cs');
		expect(record.sourceTemplate).toBe('json-ld');
		expect(record.company).toBe('B:TECH, a.s.');
		expect(record.companyUrl).toBe('https://beta.jobs.cz/firma/8xnnde/o-spolecnosti/');
		expect(record.location).toBe('U Borové 69, Havlíčkův Brod / Cyrilská 508/7, Brno - Trnitá');
		expect(record.salaryMin).toBe(40_000);
		expect(record.salaryMax).toBe(65_000);
		expect(record.salaryCurrency).toBe('CZK');
		expect(record.employmentTypes).toEqual(['full-time']);
		expect(record.requiredEducation).toBe('high-school');
		expect(record.requiredLanguages).toEqual(['Czech', 'English']);
		expect(record.categories).toEqual([
			'programátor',
			'sw architekt',
			'is/it: vývoj aplikací a systémů',
			'výroba a průmysl',
		]);
		expect(record.benefits).toEqual(['Notebook', 'Dovolená 5 týdnů']);
		expect(record.applyUrl).toBe(
			'https://beta.jobs.cz/odpovedni-formular/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/?rps=2233',
		);
		expect(record.validThrough).toBe('2027-01-03T22:59:59.999Z');
		expect(record.contactEmails).toEqual(['recruiting@btech-example.org']);
	});

	it('extracts English beta.jobs.cz detail pages with EN BasicInformationItem labels', () => {
		const fixtures = createBetaFixtures();
		const enSearch = extractSearchPage(
			fixtures.searchPages.en[0],
			'https://beta.jobs.cz/en/jobs/brno/',
		);
		const detailUrl =
			'https://beta.jobs.cz/en/company-profile/8xnnde-b-tech-a-s/job/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/';
		const fixedNow = Date.UTC(2026, 11, 4, 10, 0, 0);

		const draft = extractJobDetail(fixtures.detailPages[detailUrl], detailUrl, {
			cardFallback: enSearch.cards[1],
			nowMs: fixedNow,
		});
		const record = composeNormalizedJobRecord(draft, new Date(fixedNow).toISOString());

		expect(record.jobId).toBe('9c76c9cc-c586-4604-bb4f-63dc3f4e50ef');
		expect(record.languageMutation).toBe('en');
		expect(record.sourceTemplate).toBe('jobs-standard');
		expect(record.company).toBe('B:TECH, a.s.');
		expect(record.companyUrl).toBe('https://beta.jobs.cz/en/company-profile/8xnnde/about-us/');
		expect(record.location).toBe('U Borové 69, Havlíčkův Brod / Cyrilská 508/7, Brno - Trnitá');
		expect(record.salaryMin).toBe(40_000);
		expect(record.salaryMax).toBe(65_000);
		expect(record.salaryCurrency).toBe('CZK');
		expect(record.workMode).toBe('hybrid');
		expect(record.employmentTypes).toEqual(['full-time']);
		expect(record.requiredEducation).toBe('high-school');
		expect(record.requiredLanguages).toEqual(['Czech', 'English']);
		expect(record.categories).toEqual([
			'programmer',
			'sw architect',
			'is/it: application and system development',
			'manufacturing and industry',
		]);
		expect(record.benefits).toEqual(['Laptop', '5 weeks vacation']);
		expect(record.descriptionText).toContain('Develop PLC and industrial automation software');
		expect(record.publishedAt).toBe('2026-12-04T08:46:27.000Z');
		expect(record.applyUrl).toBe(
			'https://beta.jobs.cz/en/application-form/9c76c9cc-c586-4604-bb4f-63dc3f4e50ef/?rps=2233',
		);
	});

	it('strips agency annotations and ignores disabled "Plat neuveden" / "Salary not specified" salary boxes', () => {
		const fixtures = createBetaFixtures();
		const detailUrl = 'https://beta.jobs.cz/nabidka/31981291-2ae7-4a9c-8799-4bad43e05044/';
		const fixedNow = Date.UTC(2026, 11, 4, 10, 0, 0);

		const csDraft = extractJobDetail(fixtures.detailPages[detailUrl], detailUrl, {
			nowMs: fixedNow,
		});
		const csRecord = composeNormalizedJobRecord(csDraft, new Date(fixedNow).toISOString());

		expect(csRecord.company).toBe('People Consulting s.r.o.');
		expect(csRecord.salaryRaw).toBeNull();
		expect(csRecord.salaryMin).toBeNull();
		expect(csRecord.benefits).toEqual(['13. plat']);

		const enAgencyHtml = `<html lang="en"><body>
			<h1>Manufacturing Lead</h1>
			<div class="Flex _4bU4Uq_Salary _4bU4Uq_Salary--disabled">Salary not specified</div>
			<div class="BasicInformationItem">
				<div class="BasicInformationItem__label">Company:</div>
				<div class="BasicInformationItem__value">People Consulting s.r.o. (recruitment agency)</div>
			</div>
			<div class="x4jkqW_RichContent"><p>Lead production teams in Brno.</p></div>
		</body></html>`;

		const enDraft = extractJobDetail(
			enAgencyHtml,
			'https://beta.jobs.cz/en/work/31981291-2ae7-4a9c-8799-4bad43e05044/',
			{ nowMs: fixedNow },
		);
		expect(enDraft.company).toBe('People Consulting s.r.o.');
		expect(enDraft.salaryRaw).toBeNull();
	});

	it('preserves full backward compatibility with classic www.jobs.cz search and detail fixtures', () => {
		const classic = createDeterministicFixtures();
		const csSearch = extractSearchPage(
			classic.searchPages.cs[0],
			'https://www.jobs.cz/prace/praha/',
		);
		expect(csSearch.cards).toHaveLength(3);
		expect(csSearch.totalCountHint).toBe(6);
		expect(csSearch.nextPageUrl).toBe('https://www.jobs.cz/prace/praha/?q[]=TypeScript&page=2');
		expect(csSearch.cards[0].jobId).toBe('2001045101');
		expect(csSearch.cards[0].company).toBe('Rohlik Group Technology');
		expect(csSearch.cards[0].tags).toEqual([]);

		const detailUrl = 'https://www.jobs.cz/rpd/2001045102/';
		const detail = extractJobDetail(classic.detailPages[detailUrl], detailUrl);
		expect(detail.sourceTemplate).toBe('jobs-standard');
		expect(detail.company).toBe('Mews Systems s.r.o.');
		expect(detail.location).toBe('Praha 2 — Vinohrady');
		expect(detail.salaryRaw).toBe('95 000 – 125 000 Kč / měsíc');
	});
});
