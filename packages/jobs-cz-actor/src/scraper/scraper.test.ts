import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vite-plus/test';
import { resolveActorRuntimeInput } from './apifyAdapter.ts';
import { fetchCapybaraJobAd } from './capybara.ts';
import { buildNavigationHeaders, inspectAndValidateEffectiveUrl } from './orchestrator.ts';

function resolveFetchUrl(input: Parameters<typeof fetch>[0]): string {
	return typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
}
import {
	assertSafeTargetUrl,
	buildSearchUrls,
	classifyJobsCzUrl,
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
	normalizeEducationLevel,
	normalizeExpiryDate,
	normalizePublishedDate,
	normalizeSalary,
	normalizeUpdatedDate,
	normalizeWorkMode,
	parseActorInput,
	parseActorInputEffect,
	parseRetryAfterMs,
	recordsToCsv,
	resolveLanguagePlan,
	runJobsCzScrape,
	stripTrackingParams,
} from './index.ts';

describe('Jobs.cz Deep-Module Scraper (Effect v4)', () => {
	it('validates input with defaults and enforces friendly concurrency bounds', () => {
		const parsed = parseActorInput({
			searchQueries: ['TypeScript', 'typescript'],
			locations: ['Praha'],
		});
		expect(parsed.searchQueries).toEqual(['TypeScript']);
		expect(parsed.maxConcurrency).toBe(8);
		expect(parsed.requestDelayMs).toBe(350);
		expect(parsed.languageMutation).toBe('auto');

		const splitParsed = parseActorInput({
			searchQueries: ['typescript,javascript; python'],
			locations: ['brno,ostrava'],
			requiredLanguages: ['English, Czech'],
			categories: ['IS/IT: Konzultace, analýzy a projektové řízení'],
		});
		expect(splitParsed.searchQueries).toEqual(['typescript', 'javascript', 'python']);
		expect(splitParsed.locations).toEqual(['brno', 'ostrava']);
		expect(splitParsed.requiredLanguages).toEqual(['English', 'Czech']);
		expect(splitParsed.categories).toEqual(['IS/IT: Konzultace, analýzy a projektové řízení']);
		expect(buildSearchUrls(splitParsed, 'cs')).toHaveLength(6);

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

		// Auto defaults to 'cs' even for English IT keywords so it gets full catalog coverage
		const plan = resolveLanguagePlan(input);
		expect(plan.primary).toBe('cs');
		expect(plan.alternate).toBe('en');
		expect(plan.allowFallback).toBe(true);

		// Scoped EN queries compile to /prace/<cs-city-slug>/?lang=en with arrangement query param (no 404 /remote/ or /z-domova/)
		const enUrls = buildSearchUrls(input, 'en');
		expect(enUrls).toHaveLength(1);
		expect(enUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/prace\/praha\/\?/);
		expect(enUrls[0].url).toMatch(/lang=en/);
		expect(enUrls[0].url).toMatch(/arrangement=work-mostly-from-home/);
		expect(enUrls[0].url).not.toMatch(/\/remote\/|\/z-domova\/|work-mode=/);
		expect(enUrls[0].url).toMatch(/salary=90000/);
		expect(enUrls[0].url).toMatch(/date=7d/);

		const csUrls = buildSearchUrls(input, 'cs');
		expect(csUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/prace\/praha\/\?/);
		expect(csUrls[0].url).toMatch(/arrangement=work-mostly-from-home/);
		expect(csUrls[0].url).not.toMatch(/\/z-domova\/|work-mode=/);

		// Single-mode hybrid maps to arrangement=partial-work-from-home
		const hybridInput = parseActorInput({
			locations: ['Praha'],
			workModes: ['hybrid'],
		});
		const hybridUrls = buildSearchUrls(hybridInput, 'cs');
		expect(hybridUrls[0].url).toMatch(/arrangement=partial-work-from-home/);
		expect(hybridUrls[0].url).not.toMatch(/work-mode=/);

		// Multi-mode or on-site omits arrangement at URL level (handled by client-side matchesFacetFilters)
		const multiModeInput = parseActorInput({
			locations: ['Praha'],
			workModes: ['remote', 'hybrid'],
		});
		expect(buildSearchUrls(multiModeInput, 'cs')[0].url).not.toMatch(/arrangement=|work-mode=/);

		const onSiteInput = parseActorInput({
			locations: ['Praha'],
			workModes: ['on-site'],
		});
		expect(buildSearchUrls(onSiteInput, 'cs')[0].url).not.toMatch(/arrangement=|work-mode=/);

		// Explicit EN without location/category compiles to true /en/ portal and keeps fallback enabled
		const enNationwide = parseActorInput({
			searchQueries: ['Software Engineer'],
			locations: [],
			languageMutation: 'en',
			fallbackToAlternateLanguage: true,
		});
		const enNationwidePlan = resolveLanguagePlan(enNationwide);
		expect(enNationwidePlan.primary).toBe('en');
		expect(enNationwidePlan.alternate).toBe('cs');
		expect(enNationwidePlan.allowFallback).toBe(true);
		const enNationwideUrls = buildSearchUrls(enNationwide);
		expect(enNationwideUrls).toHaveLength(1);
		expect(enNationwideUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/en\/\?/);
		expect(enNationwideUrls[0].url).not.toMatch(/lang=en/);

		// Explicit EN with location compiles to /prace/<cs-city-slug>/?lang=en and skips redundant CS fallback
		const enPrague = parseActorInput({
			searchQueries: ['Software Engineer'],
			locations: ['Prague'],
			languageMutation: 'en',
			fallbackToAlternateLanguage: true,
		});
		const enPraguePlan = resolveLanguagePlan(enPrague);
		expect(enPraguePlan.primary).toBe('en');
		expect(enPraguePlan.alternate).toBe('cs');
		expect(enPraguePlan.allowFallback).toBe(false);
		const enPragueUrls = buildSearchUrls(enPrague);
		expect(enPragueUrls).toHaveLength(1);
		expect(enPragueUrls[0].url).toMatch(/^https:\/\/www\.jobs\.cz\/prace\/praha\/\?/);
		expect(enPragueUrls[0].url).toMatch(/lang=en/);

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

	it('prevents 1000x salaryMax inflation on unspaced Kč ranges and classifies Czech secondary education accurately', () => {
		// Regression cases from dataset IDs 2001551228, 2001546000, 2001481055, 2001166269
		const cases: ReadonlyArray<readonly [string, number, number]> = [
			['45000 – 72000 Kč / měsíc', 45_000, 72_000],
			['38000 – 47000 Kč / měsíc', 38_000, 47_000],
			['41000 – 46000 Kč / měsíc', 41_000, 46_000],
		];
		for (const [raw, expectedMin, expectedMax] of cases) {
			const parsed = normalizeSalary(raw);
			expect(parsed.salaryMin).toBe(expectedMin);
			expect(parsed.salaryMax).toBe(expectedMax);
			expect(parsed.salaryCurrency).toBe('CZK');
			expect(parsed.salaryPeriod).toBe('month');
		}

		expect(normalizeEducationLevel('Střední odborné')).toBe('high-school');
		expect(normalizeEducationLevel('Úplné střední odborné')).toBe('high-school');
		expect(normalizeEducationLevel('Vyšší odborné')).toBe('high-school');
		expect(normalizeEducationLevel('Středoškolské s maturitou')).toBe('high-school');
		expect(normalizeEducationLevel('Vysokoškolské')).toBe('university');
		expect(normalizeEducationLevel('Univerzitní')).toBe('university');
		expect(normalizeEducationLevel('Bakalářské')).toBe('university');
		expect(normalizeEducationLevel('Magisterské')).toBe('university');
		expect(normalizeEducationLevel('Vyučení')).toBe('vocational');
		expect(normalizeEducationLevel('Odborné vyučení')).toBe('vocational');

		const shorthandK = normalizeSalary('75-95k CZK / month');
		expect(shorthandK.salaryMin).toBe(75_000);
		expect(shorthandK.salaryMax).toBe(95_000);

		expect(isPrivateOrReservedIp('fd.example.com')).toBe(false);
		expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
		expect(isPrivateOrReservedIp('fd12:3456::1')).toBe(true);
	});

	it('reserves rate limiter slots synchronously for concurrent callers', async () => {
		let fakeNow = 10_000;
		const sleeps: number[] = [];
		const limiter = makeFriendlyRateLimiter({
			minDelayMs: 600,
			jitterRatio: 0,
			maxBackoffMs: 10_000,
			nowImpl: () => fakeNow,
			randomImpl: () => 0,
			sleepImpl: async (ms) => {
				sleeps.push(ms);
			},
		});

		const [w1, w2, w3] = await Promise.all([
			Effect.runPromise(limiter.acquireSlot('www.jobs.cz')),
			Effect.runPromise(limiter.acquireSlot('www.jobs.cz')),
			Effect.runPromise(limiter.acquireSlot('www.jobs.cz')),
		]);
		expect([w1, w2, w3]).toEqual([0, 600, 1200]);
		expect(sleeps).toEqual([600, 1200]);
	});

	it('ignores title referral bonuses, extracts body salary fallback without voucher false positives, preserves description blocks, and cleans contact middleName titles', () => {
		const fixedNow = Date.UTC(2026, 11, 1, 12, 0, 0);

		// Dataset ID 2001530825: referral/sign-on bonus in title must NOT become salaryRaw
		const referralHtml = `<html lang="cs"><body>
			<h1>PROJEKTANT - náborový příspěvek ve výši 50.000 Kč</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>Projekce s.r.o.</p></div>
			<div data-test="jd-body-richtext">
				<h3>Náplň práce</h3>
				<p>Práce na významných stavebních projektech.</p>
				<ul><li>Stravenková karta 180 Kč</li><li>Odměnu za doporučení nového kolegy 20 000 Kč</li><li>Flexibilní benefity až 24 000 Kč ročně</li></ul>
			</div>
		</body></html>`;
		const referralDraft = extractJobDetail(referralHtml, 'https://www.jobs.cz/rpd/2001530825/', {
			nowMs: fixedNow,
		});
		const referralRec = composeNormalizedJobRecord(referralDraft, new Date(fixedNow).toISOString());
		expect(referralRec.salaryRaw).toBeNull();
		expect(referralRec.salaryMin).toBeNull();
		expect(referralRec.salaryMax).toBeNull();
		expect(referralRec.descriptionText).toContain('Náplň práce\n');
		expect(referralRec.descriptionText).toContain('projektech.\n\n- Stravenková karta');
		expect(referralRec.descriptionText).not.toContain('projektech.Stravenková');

		// Dataset ID 2001516542: body-text salary fallback when salaryRaw is missing
		const bodySalaryHtml = `<html lang="cs"><body>
			<h1>DevSecOps Engineer a Operations Engineer</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>NÚKIB</p></div>
			<div data-test="jd-body-richtext">
				<p>Správa infrastruktury a vývoj nástrojů.</p>
				<p>Platová třída – v závislosti na délce praxe v daném oboru a se započítáním zvláštního příplatku minimálně 38 590 až 53 800 Kč; po zapracování osobní ohodnocení.</p>
			</div>
		</body></html>`;
		const bodySalaryDraft = extractJobDetail(
			bodySalaryHtml,
			'https://www.jobs.cz/rpd/2001516542/',
			{ nowMs: fixedNow },
		);
		const bodySalaryRec = composeNormalizedJobRecord(
			bodySalaryDraft,
			new Date(fixedNow).toISOString(),
		);
		expect(bodySalaryRec.salaryMin).toBe(38_590);
		expect(bodySalaryRec.salaryMax).toBe(53_800);
		expect(bodySalaryRec.salaryCurrency).toBe('CZK');
		expect(bodySalaryRec.salaryPeriod).toBe('month');

		// Dataset IDs 2001562877 / 2001546755: Capybara double-encoded &amp; + middleName role leakage
		const capyEdgeDraft = extractCapybaraJobDetail(
			{
				id: '2001562877',
				title: 'IT Security & Service Specialist',
				languageIso: 'cs',
				content: {
					htmlContent:
						'<p>Interní R&amp;amp;D centrum pro Auto Slice &amp;amp; View.</p><p>Druhý odstavec.</p>',
					sections: [
						{ title: 'Co nabízíme', text: '<ul><li>Notebook</li><li>Home office</li></ul>' },
					],
				},
				employer: {
					companyName: 'Siemens',
					contact: {
						firstName: 'Jana,',
						middleName: 'EMEA HR Manager',
						surname: 'Vanšurová',
					},
				},
			},
			'https://siemens.jobs.cz/vacancy-detail?id=2001562877',
			{ extractContacts: true, nowMs: fixedNow },
		);
		const capyEdgeRec = composeNormalizedJobRecord(capyEdgeDraft, new Date(fixedNow).toISOString());
		expect(capyEdgeRec.descriptionText).toContain('Interní R&D centrum pro Auto Slice & View.');
		expect(capyEdgeRec.descriptionText).not.toContain('&amp;');
		expect(capyEdgeRec.descriptionText).toContain('View.\n\nDruhý odstavec.');
		expect(capyEdgeRec.descriptionText).toContain('Co nabízíme\n- Notebook\n- Home office');
		expect(capyEdgeRec.contactName).toBe('Jana Vanšurová');
	});

	it('parses updatedAt separately from publishedAt and supports relative hour/minute phrases', () => {
		const fixedNow = Date.UTC(2026, 11, 2, 12, 0, 0);

		expect(normalizeUpdatedDate('Aktualizováno dnes', fixedNow)).toBe(
			new Date(fixedNow).toISOString(),
		);
		expect(normalizePublishedDate('Aktualizováno dnes', fixedNow)).toBeNull();

		expect(normalizeUpdatedDate('Aktualizováno před hodinou', fixedNow)).toBe(
			new Date(fixedNow - 3_600_000).toISOString(),
		);
		expect(normalizePublishedDate('Aktualizováno před hodinou', fixedNow)).toBeNull();

		expect(normalizeUpdatedDate('Aktualizováno včera (přidáno před týdnem)', fixedNow)).toBe(
			new Date(fixedNow - 86_400_000).toISOString(),
		);
		expect(normalizePublishedDate('Aktualizováno včera (přidáno před týdnem)', fixedNow)).toBe(
			new Date(fixedNow - 7 * 86_400_000).toISOString(),
		);

		expect(normalizePublishedDate('Přidáno před 23 minutami', fixedNow)).toBe(
			new Date(fixedNow - 23 * 60_000).toISOString(),
		);
		expect(normalizeUpdatedDate('Přidáno před 23 minutami', fixedNow)).toBeNull();

		expect(normalizePublishedDate('15 minutes ago', fixedNow)).toBe(
			new Date(fixedNow - 15 * 60_000).toISOString(),
		);
		expect(normalizePublishedDate('an hour ago', fixedNow)).toBe(
			new Date(fixedNow - 3_600_000).toISOString(),
		);

		const updatedBadgeHtml = `<html lang="cs"><body>
			<h1>TypeScript Engineer</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>Acme s.r.o.</p></div>
			<div data-test="jd-published">Aktualizováno včera (přidáno před týdnem)</div>
			<div data-test="jd-body-richtext"><p>Vývoj interních nástrojů v TypeScriptu.</p></div>
		</body></html>`;
		const draft = extractJobDetail(updatedBadgeHtml, 'https://www.jobs.cz/rpd/2001999999/', {
			nowMs: fixedNow,
		});
		const record = composeNormalizedJobRecord(draft, new Date(fixedNow).toISOString());
		expect(record.updatedAt).toBe(new Date(fixedNow - 86_400_000).toISOString());
		expect(record.publishedAt).toBe(new Date(fixedNow - 7 * 86_400_000).toISOString());
	});

	it('preserves compound Jobs.cz categories with commas and IS/IT slashes without fragments', () => {
		const htmlWithDataLayer = `<html lang="cs"><body>
			<script>window.dataLayer = [{"brand":"symbity s.r.o. 1703051933","category":"JD\\/IS*IT: Vývoj aplikací a systémů-IS*IT: Konzultace, analýzy a projektové řízení-IS*IT: Správa systémů a HW\\/Programátor"}];</script>
			<h1>PHP / Fullstack vývojář(ka)</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Zařazeno</span><p>IS/IT: Vývoj aplikací a systémů, IS/IT: Konzultace, analýzy a projektové řízení, IS/IT: Správa systémů a HW , Programátor</p></div>
			<div data-test="jd-body-richtext"><p>Vývoj webových aplikací v PHP a TypeScriptu.</p></div>
		</body></html>`;
		const fromDataLayer = extractJobDetail(
			htmlWithDataLayer,
			'https://www.jobs.cz/rpd/2001549597/',
		);
		expect(fromDataLayer.categories).toEqual([
			'IS/IT: Vývoj aplikací a systémů',
			'IS/IT: Konzultace, analýzy a projektové řízení',
			'IS/IT: Správa systémů a HW',
			'Programátor',
		]);

		// Without dataLayer, DOM fallback still preserves internal commas
		const htmlDomOnly = `<html lang="cs"><body>
			<h1>PHP / Fullstack vývojář(ka)</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Zařazeno</span><p>IS/IT: Vývoj aplikací a systémů, IS/IT: Konzultace, analýzy a projektové řízení, IS/IT: Správa systémů a HW , Programátor</p></div>
			<div data-test="jd-body-richtext"><p>Vývoj webových aplikací v PHP a TypeScriptu.</p></div>
		</body></html>`;
		const fromDom = extractJobDetail(htmlDomOnly, 'https://www.jobs.cz/rpd/2001549597/');
		expect(fromDom.categories).toEqual([
			'IS/IT: Vývoj aplikací a systémů',
			'IS/IT: Konzultace, analýzy a projektové řízení',
			'IS/IT: Správa systémů a HW',
			'Programátor',
		]);
	});

	it('parses relative hour/minute expiry countdowns into validThrough while preserving publishedRelativeRaw', () => {
		const fixedNow = Date.UTC(2026, 11, 2, 18, 0, 0);

		expect(normalizeExpiryDate('Končí za 4 hodiny', fixedNow)).toBe(
			new Date(fixedNow + 4 * 3_600_000).toISOString(),
		);
		expect(normalizeExpiryDate('Ends in 2 hours', fixedNow)).toBe(
			new Date(fixedNow + 2 * 3_600_000).toISOString(),
		);
		expect(normalizeExpiryDate('Končí za 30 minut', fixedNow)).toBe(
			new Date(fixedNow + 30 * 60_000).toISOString(),
		);

		const expiringHtml = `<html lang="cs"><body>
			<h1>Web &amp; Mobile Software Developer</h1>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>TBS s.r.o.</p></div>
			<div data-test="jd-published">Končí za 4 hodiny</div>
			<div data-test="jd-body-richtext"><p>Angular and Flutter development in Brno.</p></div>
		</body></html>`;
		const draft = extractJobDetail(expiringHtml, 'https://www.jobs.cz/rpd/2001510587/', {
			nowMs: fixedNow,
		});
		const record = composeNormalizedJobRecord(draft, new Date(fixedNow).toISOString());
		expect(record.publishedAt).toBeNull();
		expect(record.publishedRelativeRaw).toBe('Končí za 4 hodiny');
		expect(record.validThrough).toBe(new Date(fixedNow + 4 * 3_600_000).toISOString());
	});

	it('follows same-boundary *.jobs.cz 302 redirects for Capybara scripts and blocks external redirect hosts', async () => {
		const limiter = { acquireSlot: () => Effect.succeed(0) };
		const fetchSpy = vi.spyOn(globalThis, 'fetch');

		try {
			// 1. Allowed 302 redirect from manpower.jobs.cz -> site-assets.jobs.cz
			fetchSpy.mockImplementation(async (input) => {
				const url = resolveFetchUrl(input);
				if (url === 'https://manpower.jobs.cz/assets/js/script.min.js') {
					return new Response(null, {
						status: 302,
						headers: {
							location: 'https://site-assets.jobs.cz/assets/Manpower/hash/assets/js/script.min.js',
						},
					});
				}
				if (url === 'https://site-assets.jobs.cz/assets/Manpower/hash/assets/js/script.min.js') {
					return new Response(
						'var x = {"widgets":{"main":{"id":"wid-1","apiKey":"key-1","replyPath":"detail/reply"}}};',
						{ status: 200 },
					);
				}
				if (url === 'https://api.capybara.lmc.cz/api/graphql/widget') {
					return new Response(
						JSON.stringify({
							data: {
								widget: {
									jobAd: {
										id: '2001562683',
										title: 'Python Backend Developer',
									},
								},
							},
						}),
						{ status: 200, headers: { 'content-type': 'application/json' } },
					);
				}
				return new Response(null, { status: 404 });
			});

			const okResult = await fetchCapybaraJobAd(
				{
					host: 'manpower.jobs.cz',
					jobId: '2001562683',
					widgetName: 'main',
					scriptUrls: ['https://manpower.jobs.cz/assets/js/script.min.js'],
				},
				limiter,
			);
			expect(okResult?.jobAd.title).toBe('Python Backend Developer');
			expect(okResult?.replyPath).toBe('detail/reply');

			// 2. Blocked 302 redirect to an external host (SSRF protection)
			fetchSpy.mockReset();
			fetchSpy.mockImplementation(async (input) => {
				const url = resolveFetchUrl(input);
				if (url === 'https://other.jobs.cz/assets/js/script.min.js') {
					return new Response(null, {
						status: 302,
						headers: { location: 'https://evil.example.com/script.min.js' },
					});
				}
				return new Response('should-not-be-fetched', { status: 200 });
			});

			const blockedResult = await fetchCapybaraJobAd(
				{
					host: 'other.jobs.cz',
					jobId: '2001562684',
					widgetName: 'main',
					scriptUrls: ['https://other.jobs.cz/assets/js/script.min.js'],
				},
				limiter,
			);
			expect(blockedResult).toBeNull();
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('avoids false salary/benefit matches and handles workMode negations and late-body signals', () => {
		// 1. "Platform Engineer, K8s" must not match "plat" + "8" as salary, and "Nové" must not be a benefit
		const kosikHtml = `<html lang="cs"><body>
			<h1>Platform Engineer, K8s IaC Cloud</h1>
			<span class="Tag">Nové</span>
			<div data-test="jd-info-item"><span class="accessibility-hidden">Společnost</span><p>Košík.cz s.r.o.</p></div>
			<div data-test="jd-body-richtext"><p>Rozvoj Azure Kubernetes Service bez uvedené mzdy.</p></div>
		</body></html>`;
		const kosik = composeNormalizedJobRecord(
			extractJobDetail(kosikHtml, 'https://www.jobs.cz/fp/kosik-cz/2001510446/'),
			'2026-12-02T18:50:44.000Z',
		);
		expect(kosik.salaryRaw).toBeNull();
		expect(kosik.salaryMin).toBeNull();
		expect(kosik.benefits).toEqual([]);

		// 2. Smartphone compensation benefit must not be parsed as monthly salary
		const tmobileHtml = `<html lang="en"><body>
			<h1>Senior Software Engineer</h1>
			<div data-test="jd-body-richtext"><p>We offer our people the best: Smartphone: Choose your phone and get a compensation of up to 25,800 CZK every 3 years.</p></div>
		</body></html>`;
		const tmobile = composeNormalizedJobRecord(
			extractJobDetail(tmobileHtml, 'https://www.jobs.cz/rpd/2001566972/'),
			'2026-12-02T18:50:44.000Z',
		);
		expect(tmobile.salaryRaw).toBeNull();
		expect(tmobile.salaryMin).toBeNull();

		// 3. Work mode negations & Czech forms
		expect(
			normalizeWorkMode(
				'Note: No full remote. Prague & surroundings. Possibility of a hybrid setup.',
			),
		).toBe('hybrid');
		expect(
			normalizeWorkMode(
				'Occasional work from home Místo výkonu práce je 100 % onsite v naší kanceláři. Práce na dálku (remote ani hybrid) u této pozice není možná.',
			),
		).toBe('on-site');
		expect(normalizeWorkMode('Místo výkonu práce: Praha 5 – Barrandov, hybridně')).toBe('hybrid');
		expect(
			normalizeWorkMode('Nabízíme 100% remote spolupráci – možnost pracovat plně na dálku.'),
		).toBe('remote');
	});

	it('enforces charge-before-push PPE invariant so onRecord never exceeds maxPpeEventsCap', async () => {
		const pushedIds: string[] = [];
		const res = await runJobsCzScrape(
			{
				searchQueries: ['TypeScript'],
				locations: ['Praha'],
				maxItems: 10,
				enablePayPerEvent: true,
			},
			{
				mode: 'fixture',
				maxPpeEventsCap: 2,
				onRecord: (rec) => {
					pushedIds.push(rec.jobId);
				},
			},
		);
		expect(res.telemetry.ppeCharges.limitReached).toBe(true);
		expect(pushedIds.length).toBeLessThanOrEqual(2);
		expect(res.records.length).toBe(pushedIds.length);
	});

	it('forces enablePayPerEvent=true on Apify Cloud while allowing local opt-out', () => {
		const input = parseActorInput({ searchQueries: ['TypeScript'], enablePayPerEvent: false });
		expect(resolveActorRuntimeInput(input, true).enablePayPerEvent).toBe(true);
		expect(resolveActorRuntimeInput(input, false).enablePayPerEvent).toBe(false);
	});

	it('isolates startUrls-only runs without synthesizing site-wide fallback URLs or language fallback', async () => {
		const plzenUrl = 'https://www.jobs.cz/prace/plzen/';
		const input = parseActorInput({
			startUrls: [plzenUrl],
			searchQueries: [],
			locations: [],
			categories: [],
			employer: '',
			fallbackToAlternateLanguage: true,
		});

		const primary = buildSearchUrls(input);
		expect(primary).toHaveLength(1);
		expect(primary[0].url).toBe(plzenUrl);

		// languageOverride must return [] instead of synthesizing /prace/?sort=date or /en/?sort=date
		expect(buildSearchUrls(input, 'en')).toEqual([]);
		expect(buildSearchUrls(input, 'cs')).toEqual([]);

		// Even if all startUrls are external, never synthesize a nationwide Jobs.cz crawl
		const externalOnly = parseActorInput({
			startUrls: ['https://evil.example.org/jobs'],
			searchQueries: [],
			locations: [],
		});
		expect(buildSearchUrls(externalOnly)).toEqual([]);
		expect(buildSearchUrls(externalOnly, 'en')).toEqual([]);

		// Orchestrator must keep compiledUrls scoped to startUrls and skip alternate-language fallback
		const run = await runJobsCzScrape(
			{
				startUrls: [plzenUrl],
				searchQueries: [],
				locations: [],
				fallbackToAlternateLanguage: true,
				maxItems: 20,
			},
			{ mode: 'fixture' },
		);
		expect(run.compiledUrls).toEqual([plzenUrl]);
		expect(run.telemetry.fallbackLanguageTriggered).toBe(false);
	});

	it('falls back to Next.js App Router self.__next_f RSC flight payloads on beta.jobs.cz when DOM cards are absent', () => {
		const payloadObj = {
			totalItems: 16362,
			currentPageItems: [
				{
					metadata: {
						advertId: 'c2051bdb-f01f-468f-89f2-ff61e456df0c',
						publishedAt: '2026-12-03T14:56:57+01:00',
					},
					advert: {
						title: 'Brigáda: Doručovatel/ka pošty, Šťáhlavy',
						language: 'cs',
						workLocation: {
							places: [{ label: 'Šťáhlavy', city: 'Šťáhlavy' }],
							type: 'ON_SITE',
						},
						salary: { min: 151, max: 151, currency: 'CZK', period: 'HOUR' },
					},
					company: { publicName: 'Česká pošta, s.p.' },
					extended: { careerPage: { url: 'https://tvojebudoucnost.jobs.cz/pd/2001568783' } },
					deprecated: { recruitmentId: 2001568783 },
				},
				{
					metadata: {
						advertId: 'a1111111-2222-4333-8444-555555555555',
						publishedAt: '2026-12-02T10:00:00+01:00',
					},
					advert: {
						title: 'Senior TypeScript Engineer',
						language: 'en',
						workLocation: {
							places: [{ label: 'Praha' }],
							type: 'REMOTE',
						},
						salary: { min: 110000, max: 145000, currency: 'CZK', period: 'MONTH' },
					},
					company: { publicName: 'Grafton Tech' },
					extended: { careerPage: { url: 'https://grafton.jobs.cz/pd/2001568717' } },
					deprecated: {},
				},
				{
					metadata: {
						advertId: 'b2222222-3333-4444-8555-666666666666',
						publishedAt: '2026-12-01T08:30:00+01:00',
					},
					advert: {
						title: 'Product Designer',
						language: 'cs',
						workLocation: {
							places: [{ city: 'Brno' }],
							type: 'HYBRID',
						},
					},
					company: { publicName: 'Beta Studio' },
				},
			],
		};

		const serialized = `1a:["$", "$L2", null, ${JSON.stringify(payloadObj)}]\n`;
		const splitAt = Math.floor(serialized.length / 2);
		const chunk1 = JSON.stringify(serialized.slice(0, splitAt));
		const chunk2 = JSON.stringify(serialized.slice(splitAt));

		const betaHtml = `<html lang="cs"><body>
			<div class="Skeleton"></div>
			<script>self.__next_f.push([1,"malformed-non-job-chunk"])</script>
			<script>self.__next_f.push([1,${chunk1}])</script>
			<script>self.__next_f.push([1,${chunk2}])</script>
		</body></html>`;

		const extracted = extractSearchPage(betaHtml, 'https://beta.jobs.cz/prace/?sort=date');
		expect(extracted.totalCountHint).toBe(16362);
		expect(extracted.cards).toHaveLength(3);

		// 1. deprecated.recruitmentId -> canonical /rpd/<id>/ URL
		expect(extracted.cards[0].jobId).toBe('2001568783');
		expect(extracted.cards[0].detailUrl).toBe('https://www.jobs.cz/rpd/2001568783/');
		expect(extracted.cards[0].title).toBe('Brigáda: Doručovatel/ka pošty, Šťáhlavy');
		expect(extracted.cards[0].company).toBe('Česká pošta, s.p.');
		expect(extracted.cards[0].location).toBe('Šťáhlavy');
		expect(extracted.cards[0].salaryRaw).toBe('151 CZK / hour');
		expect(extracted.cards[0].publishedRelativeRaw).toBe('2026-12-03T14:56:57+01:00');
		expect(normalizeSalary(extracted.cards[0].salaryRaw).salaryMin).toBe(151);
		expect(normalizeSalary(extracted.cards[0].salaryRaw).salaryPeriod).toBe('hour');

		// 2. Fallback to extended.careerPage.url when recruitmentId is absent
		expect(extracted.cards[1].jobId).toBe('a1111111-2222-4333-8444-555555555555');
		expect(extracted.cards[1].detailUrl).toBe('https://grafton.jobs.cz/pd/2001568717');
		expect(extracted.cards[1].languageMutation).toBe('en');
		expect(extracted.cards[1].salaryRaw).toBe('110000 – 145000 CZK / month');
		expect(extracted.cards[1].tags).toContain('Remote');
		expect(normalizeSalary(extracted.cards[1].salaryRaw).salaryMin).toBe(110000);
		expect(normalizeSalary(extracted.cards[1].salaryRaw).salaryMax).toBe(145000);

		// 3. Fallback to https://beta.jobs.cz/nabidka/<advertId>/ when both recruitmentId & careerPage are absent
		expect(extracted.cards[2].jobId).toBe('b2222222-3333-4444-8555-666666666666');
		expect(extracted.cards[2].detailUrl).toBe(
			'https://beta.jobs.cz/nabidka/b2222222-3333-4444-8555-666666666666/',
		);
		expect(extracted.cards[2].location).toBe('Brno');
		expect(extracted.cards[2].tags).toContain('Hybrid');
	});

	it('classifies beta.jobs.cz detail/search URLs and preserves beta query parameters', () => {
		const csSearch = classifyJobsCzUrl(
			'https://beta.jobs.cz/prace/brno/?keywords[]=TypeScript&workAreaIds[]=20&professionIds[]=123',
		);
		expect(csSearch.kind).toBe('search');
		expect(csSearch.languageMutation).toBe('cs');
		expect(csSearch.jobId).toBeNull();
		expect(csSearch.isBetaHost).toBe(true);
		expect(csSearch.searchParams).toEqual({
			keywords: ['TypeScript'],
			workAreaIds: ['20'],
			professionIds: ['123'],
		});

		const enSearch = classifyJobsCzUrl('https://beta.jobs.cz/en/jobs/brno/?keywords[]=Developer');
		expect(enSearch.kind).toBe('search');
		expect(enSearch.languageMutation).toBe('en');
		expect(enSearch.isBetaHost).toBe(true);
		expect(enSearch.searchParams?.keywords).toEqual(['Developer']);

		const csDetail = classifyJobsCzUrl(
			'https://beta.jobs.cz/nabidka/31981291-2ae7-4a9c-8799-4bad43e05044/?rps=2233',
		);
		expect(csDetail).toMatchObject({
			kind: 'detail',
			languageMutation: 'cs',
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
			isBetaHost: true,
		});

		const csCompanyDetail = classifyJobsCzUrl(
			'https://beta.jobs.cz/firma/people-consulting/nabidka/31981291-2ae7-4a9c-8799-4bad43e05044/',
		);
		expect(csCompanyDetail).toMatchObject({
			kind: 'detail',
			languageMutation: 'cs',
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
		});

		const enWorkDetail = classifyJobsCzUrl(
			'https://beta.jobs.cz/en/work/31981291-2ae7-4a9c-8799-4bad43e05044/?rps=2233',
		);
		expect(enWorkDetail).toMatchObject({
			kind: 'detail',
			languageMutation: 'en',
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
			isBetaHost: true,
		});

		const enCompanyDetail = classifyJobsCzUrl(
			'https://beta.jobs.cz/en/company-profile/acme/job/31981291-2ae7-4a9c-8799-4bad43e05044/',
		);
		expect(enCompanyDetail).toMatchObject({
			kind: 'detail',
			languageMutation: 'en',
			jobId: '31981291-2ae7-4a9c-8799-4bad43e05044',
			isBetaHost: true,
		});

		const capybaraBetaDetail = classifyJobsCzUrl(
			'https://thermofisher.jobs.cz/pd/2001525491?originJobAdUuid=31981291-2ae7-4a9c-8799-4bad43e05044&rps=2233',
		);
		expect(capybaraBetaDetail).toMatchObject({
			kind: 'detail',
			languageMutation: 'cs',
			jobId: '2001525491',
			isBetaHost: false,
		});

		const stripped = stripTrackingParams(
			'https://beta.jobs.cz/prace/brno/?keywords[]=TypeScript&workAreaIds[]=20&professionIds[]=123&rps=2233&utm_source=test',
		);
		expect(stripped).toContain('keywords%5B%5D=TypeScript');
		expect(stripped).toContain('workAreaIds%5B%5D=20');
		expect(stripped).toContain('professionIds%5B%5D=123');
		expect(stripped).not.toContain('rps=');
		expect(stripped).not.toContain('utm_source=');
	});

	it('does not discard explicit startUrls or fall back to unfiltered /en/jobs/ on languageOverride', () => {
		const csStartOnly = parseActorInput({
			startUrls: ['https://www.jobs.cz/prace/brno/?q[]=nonexistent'],
			fallbackToAlternateLanguage: true,
		});
		const csPlan = resolveLanguagePlan(csStartOnly);
		expect(csPlan.primary).toBe('cs');
		expect(csPlan.allowFallback).toBe(false);
		expect(buildSearchUrls(csStartOnly).map((t) => t.url)).toEqual([
			'https://www.jobs.cz/prace/brno/?q[]=nonexistent',
		]);
		expect(buildSearchUrls(csStartOnly, 'cs')).toEqual([]);
		expect(buildSearchUrls(csStartOnly, 'en')).toEqual([]);

		const enBetaStartOnly = parseActorInput({
			startUrls: ['https://beta.jobs.cz/en/jobs/brno/?keywords[]=TypeScript'],
		});
		const enPlan = resolveLanguagePlan(enBetaStartOnly);
		expect(enPlan.primary).toBe('en');
		expect(enPlan.allowFallback).toBe(false);
		expect(buildSearchUrls(enBetaStartOnly)).toEqual([
			{
				url: 'https://beta.jobs.cz/en/jobs/brno/?keywords[]=TypeScript',
				kind: 'search',
				languageMutation: 'en',
				query: 'TypeScript',
			},
		]);
		expect(buildSearchUrls(enBetaStartOnly, 'cs')).toEqual([]);

		const externalOnly = parseActorInput({
			startUrls: ['https://evil.example.org/jobs'],
		});
		expect(buildSearchUrls(externalOnly)).toEqual([]);
		expect(buildSearchUrls(externalOnly, 'en')).toEqual([]);

		const mixedWithFilters = parseActorInput({
			startUrls: ['https://www.jobs.cz/prace/brno/'],
			searchQueries: ['TypeScript'],
			languageMutation: 'cs',
			fallbackToAlternateLanguage: true,
		});
		expect(resolveLanguagePlan(mixedWithFilters).allowFallback).toBe(true);
		const altFiltered = buildSearchUrls(mixedWithFilters, 'en');
		expect(altFiltered).toHaveLength(1);
		expect(altFiltered[0].url).toContain('q%5B%5D=TypeScript');
	});

	it('configures classic beta_bucket cookie in preNavigationHooks headers and records cross-subdomain redirect warnings without weakening SSRF checks', async () => {
		const wwwCsHeaders = buildNavigationHeaders('https://www.jobs.cz/prace/brno/');
		expect(wwwCsHeaders['accept-language']).toBe('cs-CZ,cs;q=0.9,en;q=0.6');
		expect(wwwCsHeaders.cookie).toBe('beta_bucket=5%3AB');

		const wwwEnMergedHeaders = buildNavigationHeaders('https://www.jobs.cz/en/', {
			Cookie: 'session=abc',
			'x-trace': '1',
		});
		expect(wwwEnMergedHeaders['accept-language']).toBe('en-US,en;q=0.9,cs;q=0.5');
		expect(wwwEnMergedHeaders.cookie).toBe('session=abc; beta_bucket=5%3AB');
		expect(wwwEnMergedHeaders.Cookie).toBeUndefined();
		expect(wwwEnMergedHeaders['x-trace']).toBe('1');

		const betaHeaders = buildNavigationHeaders('https://beta.jobs.cz/prace/brno/');
		expect(betaHeaders['accept-language']).toBe('cs-CZ,cs;q=0.9,en;q=0.6');
		expect(betaHeaders.cookie).toBeUndefined();

		const micrositeHeaders = buildNavigationHeaders(
			'https://thermofisher.jobs.cz/vacancy-detail?r=detail&id=2001525491',
		);
		expect(micrositeHeaders['accept-language']).toBe('en-US,en;q=0.9,cs;q=0.5');
		expect(micrositeHeaders.cookie).toBeUndefined();

		const counters = { securityBlockedUrls: 0, warnings: [] as string[] };
		const sameHostOk = await inspectAndValidateEffectiveUrl(
			'https://www.jobs.cz/en/search/',
			'https://www.jobs.cz/en/',
			counters,
		);
		expect(sameHostOk).toBe(true);
		expect(counters.warnings).toEqual([]);

		const betaRedirectOk = await inspectAndValidateEffectiveUrl(
			'https://www.jobs.cz/prace/brno/',
			'https://beta.jobs.cz/prace/brno/',
			counters,
		);
		expect(betaRedirectOk).toBe(true);
		expect(counters.securityBlockedUrls).toBe(0);
		expect(counters.warnings).toHaveLength(1);
		expect(counters.warnings[0]).toContain('Cross-subdomain redirect detected');
		expect(counters.warnings[0]).toContain('www.jobs.cz -> beta.jobs.cz');

		const unsafeRedirectOk = await inspectAndValidateEffectiveUrl(
			'https://www.jobs.cz/rpd/2001549597/',
			'https://evil.example.org/phish',
			counters,
		);
		expect(unsafeRedirectOk).toBe(false);
		expect(counters.securityBlockedUrls).toBe(1);
		expect(counters.warnings[1]).toContain('Blocked redirected URL');
	});
});
