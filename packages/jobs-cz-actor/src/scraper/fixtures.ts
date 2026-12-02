import type { ResolvedLanguage } from './contracts.ts';

export interface FixtureBundle {
	readonly searchPages: Readonly<Record<ResolvedLanguage, readonly string[]>>;
	readonly detailPages: Readonly<Record<string, string>>;
	readonly externalAtsPages: Readonly<Record<string, string>>;
}

function isoDaysAgo(days: number): string {
	const date = new Date(Date.now() - days * 86_400_000);
	return date.toISOString().slice(0, 10);
}

export function createDeterministicFixtures(): FixtureBundle {
	const todayIso = isoDaysAgo(0);
	const twoDaysIso = isoDaysAgo(2);
	const fourDaysIso = isoDaysAgo(4);
	const sixDaysIso = isoDaysAgo(6);
	const nineDaysIso = isoDaysAgo(9);
	const twentyTwoDaysIso = isoDaysAgo(22);

	const csSearchPage1 = `<!doctype html>
<html lang="cs">
<body>
	<h1 class="SearchHeader__count">6 pracovních nabídek</h1>
	<article class="SearchResultCard" data-job-id="2001045101">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001045101/">Senior TypeScript Platform Engineer</a></h2>
		<span data-test="serp-employer-name">Rohlik Group Technology</span>
		<span data-test="serp-locality">Praha 8 — Karlín</span>
		<span data-test="serp-salary">115 000 – 145 000 Kč / měsíc</span>
		<span data-test="serp-published">dnes</span>
	</article>
	<article class="SearchResultCard" data-job-id="2001045102">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001045102/">Full-Stack TypeScript &amp; React Developer</a></h2>
		<span data-test="serp-employer-name">Mews Systems s.r.o.</span>
		<span data-test="serp-locality">Praha 2 — Vinohrady</span>
		<span data-test="serp-salary">95 000 – 125 000 Kč / měsíc</span>
		<span data-test="serp-published">včera</span>
	</article>
	<article class="SearchResultCard" data-job-id="2001045103">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001045103/">Backend Node.js / Effect Engineer (IČO / HPP)</a></h2>
		<span data-test="serp-employer-name">Apify Technologies s.r.o.</span>
		<span data-test="serp-locality">Praha 1 — Nové Město</span>
		<span data-test="serp-salary">120 000 – 160 000 Kč / měsíc</span>
		<span data-test="serp-published">před 4 dny</span>
	</article>
	<a rel="next" href="https://www.jobs.cz/prace/praha/?q[]=TypeScript&page=2">Další</a>
</body>
</html>`;

	const csSearchPage2 = `<!doctype html>
<html lang="cs">
<body>
	<h1 class="SearchHeader__count">6 pracovních nabídek</h1>
	<article class="SearchResultCard" data-job-id="2001045104">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001045104/">Data Scraping &amp; Automation Specialist</a></h2>
		<span data-test="serp-employer-name">Seznam.cz a.s.</span>
		<span data-test="serp-locality">Praha 5 — Smíchov</span>
		<span data-test="serp-salary">85 000 – 110 000 Kč / měsíc</span>
		<span data-test="serp-published">před 6 dny</span>
	</article>
	<article class="SearchResultCard" data-job-id="2001045105">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/rpd/2001045105/">Legacy Systems Analyst (Archived Sample)</a></h2>
		<span data-test="serp-employer-name">Bohemia FinTech a.s.</span>
		<span data-test="serp-locality">Brno — střed</span>
		<span data-test="serp-salary">65 000 – 80 000 Kč / měsíc</span>
		<span data-test="serp-published">před 22 dny</span>
	</article>
</body>
</html>`;

	const enSearchPage1 = `<!doctype html>
<html lang="en">
<body>
	<h1 class="SearchHeader__count">3 English job openings</h1>
	<article class="SearchResultCard" data-job-id="2001045101">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/en/rpd/2001045101/">Senior TypeScript Platform Engineer</a></h2>
		<span data-test="serp-employer-name">Rohlik Group Technology</span>
		<span data-test="serp-locality">Prague 8 — Karlin</span>
		<span data-test="serp-salary">115 000 – 145 000 CZK / month</span>
		<span data-test="serp-published">today</span>
	</article>
	<article class="SearchResultCard" data-job-id="2001045201">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/en/rpd/2001045201/">Staff Distributed Systems Engineer (TypeScript / Rust)</a></h2>
		<span data-test="serp-employer-name">JetBrains Prague Research</span>
		<span data-test="serp-locality">Prague 4 — Pankrac</span>
		<span data-test="serp-salary">EUR 5,500 - 7,200 / month</span>
		<span data-test="serp-published">2 days ago</span>
	</article>
	<article class="SearchResultCard" data-job-id="2001045202">
		<h2><a class="SearchResultCard__titleLink" href="https://www.jobs.cz/en/rpd/2001045202/">Senior Frontend Architect (100% Remote)</a></h2>
		<span data-test="serp-employer-name">Productboard Europe</span>
		<span data-test="serp-locality">Prague — Full Remote</span>
		<span data-test="serp-salary">130k - 165k CZK / month</span>
		<span data-test="serp-published">9 days ago</span>
	</article>
</body>
</html>`;

	const detailPages: Record<string, string> = {
		// Tier 1: Rich JSON-LD JobPosting + Jobs.cz DOM overlay
		'https://www.jobs.cz/rpd/2001045101/': `<!doctype html>
<html lang="cs">
<head>
	<link rel="canonical" href="https://www.jobs.cz/rpd/2001045101/" />
	<script type="application/ld+json">
	{
		"@context": "https://schema.org/",
		"@type": "JobPosting",
		"title": "Senior TypeScript Platform Engineer",
		"description": "<p>Build resilient distributed logistics APIs using TypeScript, Node.js 22, and Effect. Hybrid model in Prague 8 with strong English team culture. Contact petra.novakova@rohlik-tech.cz or +420 777 412 890.</p>",
		"datePosted": "${todayIso}",
		"validThrough": "2027-03-01",
		"employmentType": ["FULL_TIME", "CONTRACTOR"],
		"hiringOrganization": { "name": "Rohlik Group Technology", "sameAs": "https://www.rohlik.group" },
		"jobLocation": {
			"address": { "addressLocality": "Praha 8 — Karlín", "addressRegion": "Hlavní město Praha" },
			"geo": { "latitude": 50.0933, "longitude": 14.4519 }
		},
		"baseSalary": {
			"currency": "CZK",
			"value": { "minValue": 115000, "maxValue": 145000, "unitText": "MONTH" }
		},
		"jobBenefits": ["5 weeks vacation", "Multisport card", "Hybrid home office", "Meal allowance"],
		"educationRequirements": "University"
	}
	</script>
</head>
<body>
	<h1 data-test="jd-title">Senior TypeScript Platform Engineer</h1>
	<span data-test="jd-work-mode">Hybrid</span>
	<ul class="JobDetail__benefits"><li>Stock options</li><li>Education budget 30 000 CZK</li></ul>
	<ul class="JobDetail__languages"><li>English</li><li>Czech</li></ul>
	<div class="RecruiterCard">
		<span class="RecruiterCard__name">Petra Nováková</span>
		<p>Email: petra.novakova@rohlik-tech.cz · Tel: +420 777 412 890 · noreply@jobs.cz</p>
	</div>
	<a data-test="jd-apply" href="https://www.jobs.cz/rpd/2001045101/odpovedet">Odpovědět</a>
</body>
</html>`,

		// Tier 2: Jobs.cz Standard Server-Rendered DOM (no JSON-LD)
		'https://www.jobs.cz/rpd/2001045102/': `<!doctype html>
<html lang="cs">
<head>
	<link rel="canonical" href="https://www.jobs.cz/rpd/2001045102/" />
</head>
<body>
	<h1 data-test="jd-title">Full-Stack TypeScript &amp; React Developer</h1>
	<a data-test="jd-employer-link" href="https://www.mews.com"><span data-test="jd-employer-name">Mews Systems s.r.o.</span></a>
	<span data-test="jd-locality" data-lat="50.0755" data-lng="14.4378">Praha 2 — Vinohrady</span>
	<span data-test="jd-region">Hlavní město Praha</span>
	<span data-test="jd-salary">95 000 – 125 000 Kč / měsíc</span>
	<span data-test="jd-work-mode">Plně z domova (100% remote)</span>
	<span data-test="jd-employment-type">Plný úvazek (HPP)</span>
	<span data-test="jd-education">Středoškolské s maturitou</span>
	<time datetime="${twoDaysIso}">včera</time>
	<div data-test="jd-description">
		Design hospitality cloud products in React 19 and TypeScript. Unlimited wellness days, English required.
		Reach out to talent@mews-careers.eu or call +420 602 334 910.
	</div>
	<ul class="JobDetail__benefits">
		<li>Unlimited paid time off</li>
		<li>Remote equipment stipend</li>
		<li>Language courses</li>
	</ul>
	<ul class="JobDetail__languages"><li>English</li></ul>
	<div data-test="jd-recruiter">
		<span data-test="jd-recruiter-name">Lukáš Dvořák</span>
	</div>
	<a data-test="jd-apply" href="https://www.jobs.cz/rpd/2001045102/odpovedet">Apply</a>
</body>
</html>`,

		// Tier 3: Branded Employer Microsite on Jobs.cz
		'https://www.jobs.cz/rpd/2001045103/': `<!doctype html>
<html lang="cs">
<head>
	<meta name="jobs:template" content="branded-microsite" />
	<link rel="canonical" href="https://www.jobs.cz/rpd/2001045103/" />
</head>
<body class="BrandMicrosite" data-template="branded-microsite">
	<h1>Backend Node.js / Effect Engineer (IČO / HPP)</h1>
	<div class="BrandMicrosite__company">Apify Technologies s.r.o.</div>
	<div class="JobDetail__location" data-lat="50.0811" data-lng="14.4265">Praha 1 — Nové Město</div>
	<div class="SalaryBadge">120 000 – 160 000 Kč / měsíc</div>
	<span data-test="jd-employment-type">HPP, IČO</span>
	<time datetime="${fourDaysIso}">před 4 dny</time>
	<section class="BrandMicrosite__content">
		Build high-throughput web automation engines with Crawlee v4, Apify SDK v4, and Effect TS.
		Hybrid office at Lucerna Palace in Prague or remote across CZ. English and Czech welcome.
		Contact recruiting lead klara.svobodova@apify-hiring.io or +420 731 889 204.
	</section>
	<ul class="BenefitList">
		<li>Annual conference budget</li>
		<li>Dog-friendly Lucerna office</li>
		<li>Flexible working hours</li>
		<li>Sick days</li>
	</ul>
	<a data-test="jd-apply" href="https://www.jobs.cz/rpd/2001045103/odpovedet">Apply on Jobs.cz</a>
</body>
</html>`,

		// Tier 4: Jobs.cz stub linking out to an External ATS portal
		'https://www.jobs.cz/rpd/2001045104/': `<!doctype html>
<html lang="cs">
<head>
	<link rel="canonical" href="https://www.jobs.cz/rpd/2001045104/" />
</head>
<body>
	<h1 data-test="jd-title">Data Scraping &amp; Automation Specialist</h1>
	<span data-test="jd-employer-name">Seznam.cz a.s.</span>
	<span data-test="jd-locality" data-lat="50.0706" data-lng="14.4041">Praha 5 — Smíchov</span>
	<span data-test="jd-salary">85 000 – 110 000 Kč / měsíc</span>
	<span data-test="jd-employment-type">Plný úvazek</span>
	<time datetime="${sixDaysIso}">před 6 dny</time>
	<div data-test="jd-description">Summary listing — full technical brief hosted on employer ATS.</div>
	<a data-test="jd-external-ats" data-external-ats="true" href="https://careers.seznam-ats.example.org/jobs/data-scraping-specialist">Continue to Employer ATS</a>
</body>
</html>`,

		// Older listing for testing incremental publishedWithinDays cutoff
		'https://www.jobs.cz/rpd/2001045105/': `<!doctype html>
<html lang="cs">
<head>
	<link rel="canonical" href="https://www.jobs.cz/rpd/2001045105/" />
</head>
<body>
	<h1 data-test="jd-title">Legacy Systems Analyst (Archived Sample)</h1>
	<span data-test="jd-employer-name">Bohemia FinTech a.s.</span>
	<span data-test="jd-locality">Brno — střed</span>
	<span data-test="jd-salary">65 000 – 80 000 Kč / měsíc</span>
	<time datetime="${twentyTwoDaysIso}">před 22 dny</time>
	<div data-test="jd-description">On-site analytical role in Brno supporting banking systems. Czech required.</div>
</body>
</html>`,

		// English mutation detail 1 (JSON-LD with EUR salary)
		'https://www.jobs.cz/en/rpd/2001045201/': `<!doctype html>
<html lang="en">
<head>
	<link rel="canonical" href="https://www.jobs.cz/en/rpd/2001045201/" />
	<script type="application/ld+json">
	{
		"@context": "https://schema.org/",
		"@type": "JobPosting",
		"title": "Staff Distributed Systems Engineer (TypeScript / Rust)",
		"description": "<p>Architect developer tooling and distributed build pipelines in Prague 4. Hybrid work arrangement, English working language. Direct recruiter: martin.kral@jetbrains-recruiting.org, +420 724 550 118.</p>",
		"datePosted": "${twoDaysIso}",
		"employmentType": "FULL_TIME",
		"hiringOrganization": { "name": "JetBrains Prague Research", "sameAs": "https://www.jetbrains.com" },
		"jobLocation": {
			"address": { "addressLocality": "Prague 4 — Pankrac", "addressRegion": "Prague" },
			"geo": { "latitude": 50.0516, "longitude": 14.4392 }
		},
		"baseSalary": {
			"currency": "EUR",
			"value": { "minValue": 5500, "maxValue": 7200, "unitText": "MONTH" }
		},
		"jobBenefits": ["Relocation support", "25 days paid leave", "Free lunches", "Hardware choice"],
		"educationRequirements": "University"
	}
	</script>
</head>
<body>
	<h1 data-test="jd-title">Staff Distributed Systems Engineer (TypeScript / Rust)</h1>
	<span data-test="jd-work-mode">Hybrid</span>
	<ul class="JobDetail__languages"><li>English</li></ul>
</body>
</html>`,

		// English mutation detail 2 (Full Remote)
		'https://www.jobs.cz/en/rpd/2001045202/': `<!doctype html>
<html lang="en">
<head>
	<link rel="canonical" href="https://www.jobs.cz/en/rpd/2001045202/" />
</head>
<body>
	<h1 data-test="jd-title">Senior Frontend Architect (100% Remote)</h1>
	<span data-test="jd-employer-name">Productboard Europe</span>
	<span data-test="jd-locality" data-lat="50.0878" data-lng="14.4205">Prague — Full Remote</span>
	<span data-test="jd-salary">130k - 165k CZK / month</span>
	<span data-test="jd-work-mode">100% remote</span>
	<span data-test="jd-employment-type">Full-time, Contractor (B2B)</span>
	<time datetime="${nineDaysIso}">9 days ago</time>
	<div data-test="jd-description">
		Lead design systems and React architecture across international squads. Full remote anywhere in Czechia.
		English required. Contact anna.vesela@productboard-talent.io or +420 608 901 445.
	</div>
	<ul class="JobDetail__benefits">
		<li>Equity grant</li>
		<li>Home office budget 25 000 CZK</li>
		<li>Mental health support</li>
	</ul>
	<ul class="JobDetail__languages"><li>English</li></ul>
</body>
</html>`,
	};

	const externalAtsPages: Record<string, string> = {
		'https://careers.seznam-ats.example.org/jobs/data-scraping-specialist': `<!doctype html>
<html lang="cs">
<head>
	<meta property="og:title" content="Data Scraping & Automation Specialist" />
</head>
<body>
	<main>
		<article>
			<h1>Data Scraping &amp; Automation Specialist</h1>
			<p>Own crawling infrastructure, anti-bot telemetry, and structured data extraction pipelines in TypeScript and Python. Hybrid work in Smichov, Prague with 3 days home office per week. Czech and English required.</p>
			<ul class="BenefitList">
				<li>5 weeks vacation</li>
				<li>Cafeteria 18 000 CZK/year</li>
				<li>In-house gym &amp; bike room</li>
			</ul>
			<div class="RecruiterCard">
				<span class="RecruiterCard__name">Tereza Horáková</span>
				<p>Apply directly via tereza.horakova@seznam-careers.cz or +420 775 210 644.</p>
			</div>
			<a data-test="jd-apply" href="https://careers.seznam-ats.example.org/apply/data-scraping-specialist">Submit Application</a>
		</article>
	</main>
</body>
</html>`,
	};

	return {
		searchPages: {
			cs: [csSearchPage1, csSearchPage2],
			en: [enSearchPage1],
		},
		detailPages,
		externalAtsPages,
	};
}
