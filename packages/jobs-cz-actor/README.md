# Jobs.cz Scraper (Czech & English)

Extract structured job listings, salaries, benefits, locations, work modes, and recruiter contacts from **Jobs.cz** — across both the Czech (`/prace/`) and English (`/en/` and `?lang=en`) versions of the site.

Use this Actor to build job market dashboards, track hiring trends by city or salary band, feed an ATS or CRM, or run scheduled daily alerts for newly published openings without duplicates.

## What Data Can You Extract?

Every scraped job listing is saved as a structured dataset item that you can download in **JSON, CSV, Excel, HTML, or XML**, or fetch via the Apify API:

- **Listing & employer**: `jobId`, `title`, `company`, `companyUrl`, `url`, `canonicalUrl`, `applyUrl`, `status` (`active` or `expired`)
- **Location & work mode**: `location`, `localityRegion`, `latitude`, `longitude`, `workMode` (`on-site`, `hybrid`, or `remote`)
- **Salary**: `salaryRaw`, `salaryMin`, `salaryMax`, `salaryCurrency` (`CZK`, `EUR`, `USD`), `salaryPeriod` (`month`, `hour`, `year`, `day`)
- **Role details**: `employmentTypes` (`full-time`, `part-time`, `contractor`, `internship`, `temporary`), `categories`, `benefits`, `requiredEducation`, `requiredLanguages`, `descriptionText`
- **Recruiter contacts** _(when `extractContacts` is enabled)_: `contactName`, `contactEmails`, `contactPhones` (generic `noreply` addresses are automatically excluded)
- **Timestamps & source**: `publishedAt`, `updatedAt`, `publishedRelativeRaw`, `validThrough`, `languageMutation` (`cs` or `en`), `sourceTemplate` (`json-ld`, `jobs-standard`, `branded-microsite`, `external-ats`), `isExternalAts`, `scrapedAt`

Each run also stores a `RUN_SUMMARY` JSON record in the run's default Key-Value Store containing crawl counts, language and template breakdowns, deduplication stats, warnings, and event totals.

## Input

You can search using structured filters (`searchQueries`, `locations`, `categories`, `employer`), pass direct Jobs.cz URLs (`startUrls`), or combine both.

### Key Parameters

| Parameter                      | Default          | Description                                                                                                                                                                                   |
| :----------------------------- | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `searchQueries`                | `["TypeScript"]` | Job titles, skills, or keywords to query.                                                                                                                                                     |
| `locations`                    | `["Praha"]`      | Czech cities or regions (e.g., `Praha`, `Brno`, `Ostrava`, `Plzen`).                                                                                                                          |
| `radiusKm`                     | `20`             | Commute radius around each location (`0`–`100` km).                                                                                                                                           |
| `startUrls`                    | `[]`             | Direct Jobs.cz search, category, or detail (`/rpd/{id}/`) URLs in Czech or English.                                                                                                           |
| `languageMutation`             | `"auto"`         | `"auto"` (defaults to `/prace/` for full catalog coverage), `"cs"` (`jobs.cz/prace/`), or `"en"` (`jobs.cz/en/` nationwide or `jobs.cz/prace/<city>/?lang=en` when location/category is set). |
| `fallbackToAlternateLanguage`  | `true`           | Also query the alternate language mutation if the primary returns fewer than `maxItems`.                                                                                                      |
| `categories`                   | `[]`             | Jobs.cz field slugs (e.g., `is-it-vyvoj-aplikaci-a-systemu`, `finance`, `marketing`).                                                                                                         |
| `employmentTypes`              | `[]`             | Filter by `full-time`, `part-time`, `contractor`, `internship`, or `temporary`.                                                                                                               |
| `workModes`                    | `[]`             | Filter by `on-site`, `hybrid`, or `remote`.                                                                                                                                                   |
| `salaryMin` / `salaryCurrency` | `null` / `"CZK"` | Optional minimum monthly salary threshold (`CZK`, `EUR`, or `USD`).                                                                                                                           |
| `educationLevel`               | `"any"`          | Minimum education (`any`, `elementary`, `secondary`, `high-school`, `vocational`, `university`).                                                                                              |
| `requiredLanguages`            | `[]`             | Required languages (e.g., `English`, `Czech`, `German`).                                                                                                                                      |
| `employer`                     | `""`             | Filter by employer or recruiting agency name.                                                                                                                                                 |
| `publishedWithinDays`          | `14`             | Keep only listings published or updated within the last N days (`0` disables date filtering).                                                                                                 |
| `sortBy`                       | `"date"`         | Sort order: `relevance`, `date`, or `salary`.                                                                                                                                                 |
| `maxItems`                     | `50`             | Maximum number of job listings to return (`1`–`5000`).                                                                                                                                        |
| `maxPagesPerSearch`            | `5`              | Maximum search result pages per query (`1`–`100`).                                                                                                                                            |
| `deduplicateAcrossRuns`        | `false`          | Skip `jobId`s already seen in previous runs (stored in `deduplicationStoreName`).                                                                                                             |
| `followExternalAts`            | `true`           | Follow branded company microsites and external ATS links to enrich missing details.                                                                                                           |
| `extractContacts`              | `true`           | Extract recruiter email addresses and phone numbers.                                                                                                                                          |
| `proxyConfiguration`           | Apify Proxy      | Proxy settings (Czech proxies recommended for runs above 200 listings).                                                                                                                       |

### Input Examples

#### 1. Search by keyword, city, work mode, and salary

```json
{
	"searchQueries": ["TypeScript", "Backend Developer"],
	"locations": ["Praha", "Brno"],
	"radiusKm": 20,
	"workModes": ["hybrid", "remote"],
	"employmentTypes": ["full-time", "contractor"],
	"salaryMin": 90000,
	"salaryCurrency": "CZK",
	"languageMutation": "auto",
	"fallbackToAlternateLanguage": true,
	"publishedWithinDays": 14,
	"maxItems": 100
}
```

#### 2. Scrape direct Jobs.cz search or job detail URLs

```json
{
	"startUrls": [
		{ "url": "https://www.jobs.cz/prace/praha/?q[]=Data+Engineer" },
		{ "url": "https://www.jobs.cz/en/rpd/2001045101/" }
	],
	"searchQueries": [],
	"locations": [],
	"publishedWithinDays": 0,
	"maxItems": 50
}
```

#### 3. Scheduled daily monitor (only new jobs since the last run)

```json
{
	"searchQueries": ["Product Manager"],
	"locations": ["Praha"],
	"publishedWithinDays": 2,
	"sortBy": "date",
	"deduplicateAcrossRuns": true,
	"deduplicationStoreName": "jobs-cz-seen-ids",
	"maxItems": 200
}
```

## Output Example

```json
{
	"jobId": "2001045101",
	"url": "https://www.jobs.cz/rpd/2001045101/",
	"canonicalUrl": "https://www.jobs.cz/rpd/2001045101/",
	"applyUrl": "https://www.jobs.cz/rpd/2001045101/#apply",
	"languageMutation": "cs",
	"sourceTemplate": "json-ld",
	"isExternalAts": false,
	"title": "Senior TypeScript Platform Engineer",
	"company": "Example Tech s.r.o.",
	"companyUrl": "https://www.jobs.cz/spolecnost/example-tech/",
	"location": "Praha 8 — Karlín",
	"localityRegion": "Hlavní město Praha",
	"latitude": 50.0928,
	"longitude": 14.4519,
	"workMode": "hybrid",
	"employmentTypes": ["full-time", "contractor"],
	"categories": ["IT: vývoj aplikací a systémů"],
	"salaryRaw": "115 000 – 145 000 Kč / měsíc",
	"salaryMin": 115000,
	"salaryMax": 145000,
	"salaryCurrency": "CZK",
	"salaryPeriod": "month",
	"benefits": ["5 weeks vacation", "Home office", "Multisport card"],
	"requiredEducation": "university",
	"requiredLanguages": ["Czech", "English"],
	"descriptionText": "We are looking for a Senior TypeScript Engineer to build data services...",
	"contactName": "Jana Nováková",
	"contactEmails": ["jana.novakova@example-tech.cz"],
	"contactPhones": ["+420 777 123 456"],
	"publishedAt": "2026-12-01T09:00:00.000Z",
	"updatedAt": "2026-12-02T08:15:00.000Z",
	"publishedRelativeRaw": "včera",
	"validThrough": "2026-12-31T23:59:59.000Z",
	"status": "active",
	"scrapedAt": "2026-12-02T17:30:00.000Z"
}
```

## Usage Examples

### Apify Console

1. Open the Actor in Apify Console and fill in your keywords, locations, or `startUrls`.
2. Click **Start** to run the Actor.
3. Inspect results in the **Jobs.cz Overview** table view or export them as JSON, CSV, or Excel.
4. To run automatically every morning, click **Schedules** and enable `deduplicateAcrossRuns: true`.

### JavaScript / TypeScript (`apify-client`)

```js
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });

const run = await client.actor('espoem/jobs-cz-scraper').call({
	searchQueries: ['TypeScript'],
	locations: ['Praha'],
	workModes: ['hybrid', 'remote'],
	maxItems: 50,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
console.log(`Fetched ${items.length} jobs`, items[0]);
```

### Python (`apify-client`)

```python
import os
from apify_client import ApifyClient

client = ApifyClient(os.environ["APIFY_TOKEN"])

run = client.actor("espoem/jobs-cz-scraper").call(
    run_input={
        "searchQueries": ["Data Engineer"],
        "locations": ["Praha", "Brno"],
        "publishedWithinDays": 7,
        "maxItems": 50,
    }
)

items = list(client.dataset(run["defaultDatasetId"]).iterate_items())
print(f"Fetched {len(items)} jobs")
```

### REST API (`curl`)

```bash
curl -X POST "https://api.apify.com/v2/acts/espoem~jobs-cz-scraper/run-sync-get-dataset-items?token=$APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "searchQueries": ["TypeScript"],
    "locations": ["Praha"],
    "maxItems": 25
  }'
```

## Pricing (Pay-Per-Event)

This Actor uses transparent **Pay-Per-Event** pricing and automatically stops before exceeding your configured maximum spend per run:

| Event                   | Trigger                                                                                                                       | Suggested Price                        |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| `job-listing-scraped`   | Charged once for each validated, deduplicated job listing saved to your dataset                                               | `$0.002` (`$2.00 / 1,000` listings)    |
| `external-ats-enriched` | Charged only when `followExternalAts` is enabled and an external employer career portal or ATS page provides enriched details | `$0.001` (`$1.00 / 1,000` enrichments) |

Set `followExternalAts: false` if you only want data directly from Jobs.cz pages.

## FAQs

### How does Czech vs. English language handling work?

Jobs.cz publishes listings on `/prace/` (full Czech + English catalog) and `/en/` (nationwide English portal, which does not support city-slug path routes). With `languageMutation: "auto"`, the Actor defaults to `/prace/<city>/` so English IT keywords still get full catalog coverage. When you explicitly select `languageMutation: "en"`, nationwide searches hit `/en/` while city/category-scoped searches use `/prace/<city>/?lang=en` (English UI over the full city catalog) and skip redundant fallback to `/prace/`.

### How are salaries parsed?

Both Czech (`115 000 – 145 000 Kč / měsíc`) and English (`4,500–5,500 EUR / month`) formats are parsed into `salaryMin`, `salaryMax`, `salaryCurrency`, and `salaryPeriod`, while preserving the original text in `salaryRaw`. When a listing does not state a salary, those fields are `null`.

### How do I avoid scraping the same jobs on scheduled runs?

Set `deduplicateAcrossRuns: true`, keep a consistent `deduplicationStoreName` (default: `jobs-cz-seen-ids`), and set `publishedWithinDays` to match your schedule cadence (for example, `2` days for a daily schedule).

### Do I need proxies?

Small runs (up to ~100–200 listings) usually succeed with default Apify Proxy settings. For larger or frequent scheduled runs, select Czech (`CZ`) datacenter or residential proxies in `proxyConfiguration`.

### Why is the Actor slower than aggressive scrapers?

By default, concurrency is capped at `8` with a `350 ms` per-host delay and randomized jitter. This keeps requests polite, respects `Retry-After` headers, and avoids temporary blocks. You can tune `maxConcurrency` (up to `10`) and `requestDelayMs` in the input if needed.

### Can I disable contact extraction or external ATS visits?

Yes. Set `extractContacts: false` to omit recruiter emails and phone numbers, and `followExternalAts: false` to stay strictly on `jobs.cz` domains.

## Security & Architecture Matrix (STRIDE / OWASP Top 10 / SOLID / Low-Memory)

| Control                                                     | Threat / Standard                            | Implementation & Verification                                                                                                                                                                                                                                                     |
| :---------------------------------------------------------- | :------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host allowlist + DNS IP block + redirect revalidation       | OWASP A10 (SSRF), STRIDE Spoofing/EoP        | `assertSafeTargetUrl`, `assertSafeResolvedAddress`, `assertSafeRedirectTarget` (`jobs.cz` domains + opt-in external ATS only; IPv4/IPv6 private/loopback/link-local blocked) — `packages/scraper-core/src/security.test.ts`, `packages/jobs-cz-actor/src/scraper/scraper.test.ts` |
| Strict Effect v4 Schema validation + CSV neutralization     | OWASP A03 (Injection), STRIDE Tampering      | `parseActorInputEffect`, `neutralizeCsvFormula`, `escapeCsvCell`, bilingual HTML/RSC/JSON-LD sanitization — `packages/jobs-cz-actor/src/scraper/{scraper,betaExtractors}.test.ts`                                                                                                 |
| 2 MiB response cap + polite rate limiting & PPE budget halt | STRIDE DoS, OWASP A04                        | `readResponseTextWithLimit`, `FriendlyRateLimiter` (`Retry-After` + jitter), `ChargeMeter` (`eventChargeLimitReached` halt) + TLA+ model checking — `packages/scraper-core/src/{guardrails,rateLimiter}.test.ts`                                                                  |
| GDPR data minimization & zero-secret logging                | OWASP A02/A09, STRIDE Info Disclosure        | `extractContacts: false` default; proxy creds injected via Apify Proxy + `NODE_USE_ENV_PROXY=1` and never written to dataset or `RUN_SUMMARY` — `packages/jobs-cz-actor/src/scraper/scraper.test.ts`                                                                              |
| Deep-module SOLID ports & bounded memory                    | Performance (≤512 MB default), SOLID DIP/SRP | Streaming `onRecord` (`Actor.pushData`) callback, Effect `Context.Service` + `Layer` seams, zero `apify` imports in `dist-sdk/` (`bun run verify:sdk`)                                                                                                                            |
