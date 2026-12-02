import { Effect } from 'effect';
import { describe, expect, it } from 'vite-plus/test';
import {
	assertSafeTargetUrl,
	buildSearchUrls,
	composeNormalizedJobRecord,
	computeBackoffMs,
	detectCapybaraMicrosite,
	extractCapybaraJobDetail,
	extractCapybaraWidgetConfig,
	extractJobDetail,
	extractRecruiterContacts,
	extractSearchPage,
	isJobsCzBrandedSubdomain,
	isPrivateOrReservedIp,
	makeFriendlyRateLimiter,
	neutralizeCsvFormula,
	normalizeExpiryDate,
	normalizePublishedDate,
	normalizeSalary,
	parseActorInput,
	parseActorInputEffect,
	parseRetryAfterMs,
	recordsToCsv,
	resolveLanguagePlan,
	runJobsCzScrape,
} from './index.ts';

describe('Jobs.cz Deep-Module Scraper (Effect v4)', () => {
	it('validates input with defaults and enforces friendly concurrency bounds', () => {
		const parsed = parseActorInput({
			searchQueries: ['TypeScript', 'typescript'],
			locations: ['Praha'],
		});
		expect(parsed.searchQueries).toEqual(['TypeScript']);
		expect(parsed.maxConcurrency).toBe(3);
		expect(parsed.requestDelayMs).toBe(600);
		expect(parsed.languageMutation).toBe('auto');

		const exit = Effect.runSyncExit(
			parseActorInputEffect({
				searchQueries: ['TypeScript'],
				maxConcurrency: 25,
			}),
		);
		expect(exit._tag).toBe('Failure');
	});

	it('enforces STRIDE / OWASP SSRF guard on private IPs, metadata endpoints, and non-HTTPS while allowing *.jobs.cz microsites', () => {
		expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
		expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
		expect(isPrivateOrReservedIp('10.24.0.5')).toBe(true);
		expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
		expect(isPrivateOrReservedIp('::1')).toBe(true);
		expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);

		expect(() =>
			assertSafeTargetUrl('https://www.jobs.cz/prace/praha/', { allowExternalHosts: false }),
		).not.toThrow();
		expect(() =>
			assertSafeTargetUrl('https://beta.jobs.cz/nabidka/7f6b7aba-fd49-43d5-af15-6a5ce2a98a20/', {
				allowExternalHosts: false,
			}),
		).not.toThrow();
		expect(() =>
			assertSafeTargetUrl('https://thermofisher.jobs.cz/vacancy-detail?r=detail&id=2001525491', {
				allowExternalHosts: false,
			}),
		).not.toThrow();
		expect(isJobsCzBrandedSubdomain('https://thermofisher.jobs.cz/vacancy-detail')).toBe(true);
		expect(isJobsCzBrandedSubdomain('https://www.jobs.cz/rpd/2001549597/')).toBe(false);

		expect(() =>
			assertSafeTargetUrl('http://www.jobs.cz/prace/praha/', { allowExternalHosts: false }),
		).toThrow();
		expect(() =>
			assertSafeTargetUrl('https://169.254.169.254/latest/meta-data/', {
				allowExternalHosts: true,
			}),
		).toThrow();
		expect(() =>
			assertSafeTargetUrl('https://evil.example.org/jobs', { allowExternalHosts: false }),
		).toThrow();
		expect(() =>
			assertSafeTargetUrl('https://jobs.cz.evil.example.org/jobs', { allowExternalHosts: false }),
		).toThrow();
		expect(() =>
			assertSafeTargetUrl('https://careers.company.example.org/jobs/1', {
				allowExternalHosts: true,
			}),
		).not.toThrow();
	});

	it('neutralizes spreadsheet formula injection in CSV exports', () => {
		expect(neutralizeCsvFormula('=CMD()')).toBe("'=CMD()");
		expect(neutralizeCsvFormula('+1+2')).toBe("'+1+2");
		expect(neutralizeCsvFormula('-100')).toBe("'-100");
		expect(neutralizeCsvFormula('@SUM(A1)')).toBe("'@SUM(A1)");
		expect(neutralizeCsvFormula('Senior Engineer')).toBe('Senior Engineer');
	});

	it('parses Retry-After headers and computes polite backoff in FriendlyRateLimiter', async () => {
		expect(parseRetryAfterMs('5')).toBe(5000);
		expect(computeBackoffMs(500, 2, null, 30_000, 0)).toBe(2000);
		expect(computeBackoffMs(500, 1, '4', 30_000, 0)).toBe(4000);

		let fakeNow = 10_000;
		const sleeps: number[] = [];
		const limiter = makeFriendlyRateLimiter({
			minDelayMs: 500,
			jitterRatio: 0,
			maxBackoffMs: 10_000,
			nowImpl: () => fakeNow,
			randomImpl: () => 0,
			sleepImpl: async (ms) => {
				sleeps.push(ms);
				fakeNow += ms;
			},
		});

		await Effect.runPromise(limiter.acquireSlot('www.jobs.cz'));
		await Effect.runPromise(limiter.acquireSlot('www.jobs.cz'));
		const stats = await Effect.runPromise(limiter.getStats());

		expect(sleeps).toEqual([500]);
		expect(stats.totalAcquisitions).toBe(2);
	});

	it('compiles bilingual Czech and English Jobs.cz URLs including arbitrary Czech cities', () => {
		const input = parseActorInput({
			searchQueries: ['Senior Engineer'],
			locations: ['Praha'],
			radiusKm: 25,
			languageMutation: 'auto',
			salaryMin: 90000,
			workModes: ['remote'],
			employmentTypes: ['full-time', 'contractor'],
			publishedWithinDays: 7,
			sortBy: 'date',
		});

		const plan = resolveLanguagePlan(input);
		expect(plan.primary).toBe('en');
		expect(plan.alternate).toBe('cs');

		const enUrls = buildSearchUrls(input, 'en');
		expect(enUrls).toHaveLength(1);
		expect(enUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/en\/jobs\/prague\/remote\//);
		expect(enUrls[0].url).toMatch(/salary=90000/);
		expect(enUrls[0].url).toMatch(/date=7d/);

		const csUrls = buildSearchUrls(input, 'cs');
		expect(csUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/prace\/praha\/z-domova\//);

		// Arbitrary Czech city outside alias table slugifies dynamically
		const customCity = parseActorInput({
			searchQueries: ['Svářeč'],
			locations: ['Mladá Boleslav'],
			languageMutation: 'cs',
		});
		const customUrls = buildSearchUrls(customCity, 'cs');
		expect(customUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/prace\/mlada-boleslav\//);
	});

	it('normalizes Czech and English salaries, zero-width chars, month-day dates, expiry hints, and local Czech phones', () => {
		const czSalary = normalizeSalary('Plat 60 000 \u200d–\u200d 110 000 Kč');
		expect(czSalary.salaryRaw).toBe('Plat 60 000 – 110 000 Kč');
		expect(czSalary.salaryMin).toBe(60_000);
		expect(czSalary.salaryMax).toBe(110_000);
		expect(czSalary.salaryCurrency).toBe('CZK');
		expect(czSalary.salaryPeriod).toBe('month');

		const dottedRange = normalizeSalary('C++ Developer (75-95.000 Kč)');
		expect(dottedRange.salaryMin).toBe(75_000);
		expect(dottedRange.salaryMax).toBe(95_000);

		const eurSalary = normalizeSalary('EUR 5,500 - 7,200 / month');
		expect(eurSalary.salaryMin).toBe(5500);
		expect(eurSalary.salaryMax).toBe(7200);
		expect(eurSalary.salaryCurrency).toBe('EUR');

		const compactSalary = normalizeSalary('130k - 165k CZK / month');
		expect(compactSalary.salaryMin).toBe(130_000);
		expect(compactSalary.salaryMax).toBe(165_000);

		const fixedNow = Date.UTC(2026, 11, 1, 12, 0, 0); // 2026-12-01
		expect(normalizePublishedDate('dnes', fixedNow)).toBe(new Date(fixedNow).toISOString());
		expect(normalizePublishedDate('před 3 dny', fixedNow)).toBe(
			new Date(fixedNow - 3 * 86_400_000).toISOString(),
		);
		expect(normalizePublishedDate('2 days ago', fixedNow)).toBe(
			new Date(fixedNow - 2 * 86_400_000).toISOString(),
		);
		expect(normalizePublishedDate('26. listopadu', fixedNow)).toBe('2026-11-26T09:00:00.000Z');
		expect(normalizePublishedDate('25. november', fixedNow)).toBe('2026-11-25T09:00:00.000Z');
		// Expiry hints must NOT become publishedAt, they resolve via normalizeExpiryDate
		expect(normalizePublishedDate('Končí zítra', fixedNow)).toBeNull();
		expect(normalizeExpiryDate('Končí zítra', fixedNow)).toBe(
			new Date(fixedNow + 86_400_000).toISOString(),
		);
		// Malformed beta.jobs.cz ISO validThrough with duplicate T23:59 suffix
		expect(normalizeExpiryDate('2026-12-23T23:59:59.999+01:00T23:59', fixedNow)).toBe(
			'2026-12-23T22:59:59.999Z',
		);

		const contacts = extractRecruiterContacts(
			'Write to noreply@jobs.cz or petra.novakova@rohlik-tech.cz, tel +420 777 412 890.',
			'Petra Nováková',
			['702 100 899'],
		);
		expect(contacts.contactEmails).toEqual(['petra.novakova@rohlik-tech.cz']);
		expect(contacts.contactPhones).toEqual(['+420 702 100 899', '+420 777 412 890']);
		expect(contacts.contactName).toBe('Petra Nováková');
	});

	it('extracts full metadata from real live Jobs.cz SearchResultCard, classic /rpd/ Spirit UI, beta.jobs.cz, and Capybara microsites', () => {
		const fixedNow = Date.UTC(2026, 11, 1, 12, 0, 0);

		// 1. Live SearchResultCard
		const searchHtml = `<html lang="cs"><body>
			<article class="SearchResultCard">
				<header class="SearchResultCard__header">
					<h2 class="SearchResultCard__title">
						<a data-jobad-id="2001549597" class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001549597/?searchId=abc&rps=233">PHP / Fullstack vývojář(ka)</a>
					</h2>
					<div class="SearchResultCard__status">26. listopadu</div>
				</header>
				<div class="SearchResultCard__body">
					<span class="Tag Tag--success">Plat 60 000 \u200d–\u200d 110 000 Kč</span>
					<span class="Tag Tag--neutral">Možnost občasné práce z domova</span>
				</div>
				<footer class="SearchResultCard__footer">
					<ul class="SearchResultCard__footerList">
						<li class="SearchResultCard__footerItem"><span translate="no">symbity s.r.o.</span></li>
						<li data-test="serp-locality" class="SearchResultCard__footerItem">Brno – Slatina</li>
					</ul>
				</footer>
			</article>
		</body></html>`;

		const searchRes = extractSearchPage(
			searchHtml,
			'https://www.jobs.cz/prace/brno/?q[]=Developer',
		);
		expect(searchRes.cards).toHaveLength(1);
		expect(searchRes.cards[0].company).toBe('symbity s.r.o.');
		expect(searchRes.cards[0].tags).toEqual(['Možnost občasné práce z domova']);

		// 2. Classic www.jobs.cz /rpd/ Spirit UI
		const rpdHtml = `<html lang="cs"><body>
			<h1>PHP / Fullstack vývojář(ka)</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>symbity s.r.o.</p></div>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Požadované vzdělání</span><p>Vzdělání není podstatné</p></div>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Požadované jazyky</span><p>Čeština (Výborná), Angličtina (Pokročilá)</p></div>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Zařazeno</span><p>IS/IT: Vývoj aplikací a systémů, Programátor</p></div>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Typ pracovního poměru</span><p>Práce na plný úvazek</p></div>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Typ smluvního vztahu</span><p>Pracovní smlouva, Práce na živnostenský list (IČO)</p></div>
			<p data-test="jd-info-location">Slatinka 144/9, Brno – Slatina</p>
			<div data-test="jd-salary">Plat 60 000 \u200d–\u200d 110 000 Kč</div>
			<div data-test="jd-body-richtext">Pracovní nabídka Hledáme seniorního vývojáře pro naše webové aplikace v PHP a TypeScriptu.</div>
			<span data-test="jd-benefits">Možnost občasné práce z domova</span>
			<span data-test="jd-benefits">Notebook</span>
			<a data-test="jd-reply-button-top" href="https://www.jobs.cz/jof/2001549597/">Odpovědět</a>
			<a data-test="jd-contact-company" href="https://www.jobs.cz/jof/2001549597/">Tomáš Pokorný</a>
			<p data-test="jd-contact-phone">702 100 899</p>
		</body></html>`;

		const rpdDraft = extractJobDetail(
			rpdHtml,
			'https://www.jobs.cz/rpd/2001549597/?searchId=abc&rps=233',
			{ cardFallback: searchRes.cards[0], extractContacts: true, nowMs: fixedNow },
		);
		const rpdRecord = composeNormalizedJobRecord(rpdDraft, new Date(fixedNow).toISOString());
		expect(rpdRecord.company).toBe('symbity s.r.o.');
		expect(rpdRecord.canonicalUrl).toBe('https://www.jobs.cz/rpd/2001549597/');
		expect(rpdRecord.applyUrl).toBe('https://www.jobs.cz/jof/2001549597/');
		expect(rpdRecord.location).toBe('Slatinka 144/9, Brno – Slatina');
		expect(rpdRecord.workMode).toBe('hybrid');
		expect(rpdRecord.employmentTypes).toEqual(['full-time', 'contractor']);
		expect(rpdRecord.requiredLanguages).toEqual(['Czech', 'English']);
		expect(rpdRecord.requiredEducation).toBeNull();
		expect(rpdRecord.benefits).toEqual(['Možnost občasné práce z domova', 'Notebook']);
		expect(rpdRecord.categories).toContain('Programátor');
		expect(rpdRecord.descriptionText).toContain('Hledáme seniorního vývojáře');
		expect(rpdRecord.contactName).toBe('Tomáš Pokorný');
		expect(rpdRecord.contactPhones).toEqual(['+420 702 100 899']);
		expect(rpdRecord.publishedAt).toBe('2026-11-26T09:00:00.000Z');

		// 3. Capybara *.jobs.cz microsite detection, widget parser, and GraphQL mapping
		const micrositeHtml = `<html><body>
			<div id="vacancy-detail" data-widget-name="main-en"><div class="cp-loader cp-loader--detail"></div></div>
			<script src="/assets/js/script.min.js?av=123"></script>
		</body></html>`;
		const hint = detectCapybaraMicrosite(
			micrositeHtml,
			'https://thermofisher.jobs.cz/vacancy-detail?r=detail&id=2001525491&rps=233',
		);
		expect(hint).not.toBeNull();
		expect(hint?.widgetName).toBe('main-en');

		const widgetConfig = extractCapybaraWidgetConfig(
			'...,"widgets":{"main":{"id":"id-cs","apiKey":"key-1"},"main-en":{"id":"id-en","apiKey":"key-1","replyPath":"vacancy-detail/reply"}},...',
			'main-en',
		);
		expect(widgetConfig).toEqual({
			widgetId: 'id-en',
			apiKey: 'key-1',
			replyPath: 'vacancy-detail/reply',
		});

		const capyDraft = extractCapybaraJobDetail(
			{
				id: '2001525491',
				title: 'Full-Stack Engineer (C#/.NET)',
				validFrom: '2026-11-09T15:46:47+01:00',
				languageIso: 'en',
				content: { htmlContent: '<p>Build scientific software in Brno.</p>' },
				locations: [
					{
						region: 'Jihomoravský',
						city: 'Brno',
						cityPart: 'Černovice',
						street: 'Vlastimila Pecha',
						number: '1282',
						latitude: '49.176559',
						longitude: '16.665068',
					},
				],
				parameters: {
					employmentTypesObjects: [{ label: 'Full-time work' }],
					requiredEducation: 'University',
					requiredLanguages: [{ language: 'English', skill: 'Advanced' }],
					benefitsObjects: [{ label: 'Occasional work from home' }, { label: 'Sick days' }],
				},
				employer: {
					companyName: 'Thermo Fisher Scientific',
					contact: { firstName: 'Václav', surname: 'Němec' },
					phone: '736112665',
				},
			},
			'https://thermofisher.jobs.cz/vacancy-detail?r=detail&id=2001525491&rps=233',
			{ replyPath: 'vacancy-detail/reply', extractContacts: true, nowMs: fixedNow },
		);
		const capyRec = composeNormalizedJobRecord(capyDraft, new Date(fixedNow).toISOString());
		expect(capyRec.sourceTemplate).toBe('branded-microsite');
		expect(capyRec.isExternalAts).toBe(false);
		expect(capyRec.company).toBe('Thermo Fisher Scientific');
		expect(capyRec.contactName).toBe('Václav Němec');
		expect(capyRec.contactPhones).toEqual(['+420 736 112 665']);
		expect(capyRec.localityRegion).toBe('Jihomoravský');
		expect(capyRec.latitude).toBeCloseTo(49.176559, 4);
		expect(capyRec.workMode).toBe('hybrid');
		expect(capyRec.requiredEducation).toBe('university');
		expect(capyRec.publishedAt).toBe('2026-11-09T14:46:47.000Z');
	});

	it('executes deterministic fixture scrape across 4 templates, bilingual fallback, dedup, incremental cutoff, and PPE caps', async () => {
		const result = await runJobsCzScrape(
			{
				searchQueries: ['TypeScript'],
				locations: ['Praha'],
				languageMutation: 'cs',
				fallbackToAlternateLanguage: true,
				publishedWithinDays: 14,
				maxItems: 20,
				followExternalAts: true,
				extractContacts: true,
				enablePayPerEvent: true,
			},
			{ mode: 'fixture' },
		);

		// 4 fresh CZ listings + 2 unique EN listings (2001045101 deduplicated across CZ & EN; 22-day-old job filtered out)
		expect(result.records).toHaveLength(6);
		expect(result.telemetry.fallbackLanguageTriggered).toBe(true);
		expect(result.telemetry.jobsDeduplicated).toBe(1);
		expect(result.telemetry.jobsFilteredOut).toBe(1);
		expect(result.telemetry.externalAtsVisited).toBe(1);
		expect(result.telemetry.templateBreakdown['json-ld']).toBeGreaterThanOrEqual(2);
		expect(result.telemetry.templateBreakdown['jobs-standard']).toBeGreaterThanOrEqual(2);
		expect(result.telemetry.templateBreakdown['branded-microsite']).toBe(1);
		expect(result.telemetry.templateBreakdown['external-ats']).toBe(1);
		expect(result.telemetry.languageBreakdown.cs).toBe(4);
		expect(result.telemetry.languageBreakdown.en).toBe(2);
		expect(result.telemetry.ppeCharges.events['job-listing-scraped']).toBe(6);
		expect(result.telemetry.ppeCharges.events['external-ats-enriched']).toBe(1);

		const csv = recordsToCsv(result.records);
		expect(csv).toMatch(/^jobId,title,company/);

		// Verify PPE spending cap halts execution cleanly
		const capped = await runJobsCzScrape(
			{
				searchQueries: ['TypeScript'],
				locations: ['Praha'],
				maxItems: 20,
				enablePayPerEvent: true,
			},
			{ mode: 'fixture', maxPpeEventsCap: 2 },
		);
		expect(capped.records.length).toBeLessThanOrEqual(3);
		expect(capped.telemetry.ppeCharges.limitReached).toBe(true);
	});
});
