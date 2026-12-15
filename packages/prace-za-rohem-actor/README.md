# Práce za Rohem Scraper (Czechia)

Extract structured Czech job listings, geo-radius distances, salaries, employer details, native Atmoskop ratings, and optional ARES/Atmoskop enrichments from **Práce za Rohem** (`pracezarohem.cz`).

Use this Actor to monitor regional hiring across all 14 Czech regions (`kraje`), benchmark hourly and monthly wages, build local job-market datasets, or run scheduled incremental feeds without duplicate listings.

## Features

- **Geo-Radius & 14 Czech Regions (`kraje`)**: Search around any Czech city or address (`locations` + `radiusKm` 1–100 km) with automatic geocoding, target specific regions, or enable `partitionByRegion` for full nationwide coverage.
- **Native Czech Filters**: Filter directly at the API level by `employmentTypes` (`full-time`, `part-time`, `temporary`), `educationLevel`, `salaryMin`, `salaryPeriod` (`month` or `hour`), and `sortBy` (`time` or `distance`).
- **Client-Side Filtering**: Narrow results further by `publishedWithinDays`, `onlyDirectEmployers` (excludes staffing agencies), and `excludeKeywords`.
- **Opt-In External Enrichments**: Enrich employers with official Czech **ARES** company records (`includeCompanyInfo`: IČO, legal form, registered address, CZ-NACE) and detailed **Atmoskop** sub-scores (`includeEmployerRating`) with per-company caching so each employer is fetched and billed at most once per run.
- **GDPR-Safe Contact Extraction**: Recruiter personal data is redacted by default (`extractContacts: false`). Enable `extractContacts: true` only when you have a valid legal basis to collect recruiter names, emails, and phone numbers.
- **Built-In Pagination & Rate-Limit Protection**: Automatically enforces Práce za Rohem's 5,000-offset ceiling (avoiding HTTP 500 errors) and applies polite per-host spacing with `Retry-After` backoff.

## What Data Can You Extract?

Every listing is stored as a structured dataset item downloadable in **JSON, CSV, Excel, HTML, or XML**, or accessible via the Apify API:

- **Listing & employer**: `jobId`, `title`, `company`, `companyWebsite`, `isAgency`, `isPromoted`, `url`, `canonicalUrl`, `replyMethod`, `cvRequired`
- **Location & distance**: `location`, `locationDetail`, `latitude`, `longitude`, `distanceKm`, `distanceText`, `sourceRegion`
- **Salary**: `salaryRaw`, `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryPeriod` (`month` or `hour`)
- **Role details** _(populated when `includeDetails: true`)_: `employmentTypes`, `educationLevel`, `descriptionShort`, `descriptionText` (clean plain text), `jobProperties`
- **Native Atmoskop summary** _(included free when present on the listing)_: `atmoskop` (`employerSatisfaction`, `numberOfReviews`, `stars`, `url`)
- **ARES company enrichment** _(opt-in via `includeCompanyInfo: true`)_: `companyIco`, `companyLegalForm`, `companyAddress`, `companyNace`
- **Detailed Atmoskop ratings** _(opt-in via `includeEmployerRating: true`)_: `employerRating` (`overallScore`, `reviewCount`, `subScores`, `sourceUrl`)
- **Recruiter contacts** _(opt-in via `extractContacts: true`)_: `contactName`, `contactEmails`, `contactPhones`
- **Timestamps & provenance**: `publishedAt`, `validThrough`, `ageGroup`, `expirationGroup`, `sourceQuery`, `scrapedAt`

Each run also writes a `RUN_SUMMARY` JSON object to the default Key-Value Store containing run counts, warnings (including pagination-ceiling notices), rate-limit stats, and Pay-Per-Event totals.

## Input Configuration

You can search with structured filters (`searchQueries`, `locations`, `regions`), pass direct Práce za Rohem URLs (`startUrls`), or combine both.

### Key Parameters

| Parameter                | Default                      | Description                                                                                                                                                                                                                        |
| :----------------------- | :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `searchQueries`          | `[]`                         | Keywords or job titles to search (e.g., `["skladník", "řidič"]`). Leave empty to fetch all jobs in area.                                                                                                                           |
| `locations`              | `[]`                         | Czech cities, addresses, or `@lat,lon` coordinates (e.g., `["Brno"]`, `["Praha"]`).                                                                                                                                                |
| `regions`                | `[]`                         | Specific Czech regions (`kraje`) slugs (e.g., `["jihomoravsky-kraj", "hlavni-mesto-praha"]`).                                                                                                                                      |
| `radiusKm`               | `50`                         | Search radius in kilometers (`1`–`100`) around each resolved location or region centroid.                                                                                                                                          |
| `startUrls`              | `[]`                         | Direct Práce za Rohem search (`/nabidky/...`), API, or job detail (`/dl/jd/<id>`) URLs.                                                                                                                                            |
| `employmentTypes`        | `[]`                         | Native API filter: `full-time` (Plný úvazek), `part-time` (Částečný úvazek), `temporary` (Brigáda).                                                                                                                                |
| `educationLevel`         | `"any"`                      | Candidate qualification ceiling (`any`, `elementary`, `apprenticeship`, `secondary`, `university`). Matches PZR backend semantics: e.g., `secondary` includes jobs requiring elementary, apprenticeship, or unspecified education. |
| `salaryMin`              | `null`                       | Minimum salary in CZK (interpreted via `salaryPeriod`). Enforced client-side: undisclosed-salary rows are excluded, and hourly↔monthly amounts are normalized at 160 h/mo.                                                         |
| `salaryPeriod`           | `"month"`                    | Salary unit for `salaryMin`: `month` (Měsíčně) or `hour` (Za hodinu). Hourly and monthly listings are normalized at 160 h/mo against `salaryMin`.                                                                                  |
| `sortBy`                 | `"time"`                     | Sort order: `time` (newest first) or `distance` (closest first).                                                                                                                                                                   |
| `publishedWithinDays`    | `0`                          | Keep only listings published within the last N days (`0` disables date filtering).                                                                                                                                                 |
| `onlyDirectEmployers`    | `false`                      | Exclude listings posted by staffing/recruiting agencies.                                                                                                                                                                           |
| `excludeKeywords`        | `[]`                         | Case-insensitive keywords to exclude from title or description.                                                                                                                                                                    |
| `includeDetails`         | `false`                      | Fetch full advert detail (plain-text description, job properties). Automatically enabled if `extractContacts: true`.                                                                                                               |
| `extractContacts`        | `false`                      | **GDPR opt-in**: include recruiter name, email, and phone. When `false`, all recruiter PII is redacted.                                                                                                                            |
| `includeCompanyInfo`     | `false`                      | **Opt-in enrichment (extra PPE)**: look up official ARES company metadata (cached per company).                                                                                                                                    |
| `includeEmployerRating`  | `false`                      | **Opt-in enrichment (extra PPE)**: fetch detailed Atmoskop sub-scores (cached per company).                                                                                                                                        |
| `partitionByRegion`      | `false`                      | Split nationwide searches across all 14 Czech regions (`kraje`) to go beyond the 5,050-item query cap.                                                                                                                             |
| `deduplicateAcrossRuns`  | `false`                      | Skip `jobId`s already stored in `deduplicationStoreName` from previous runs.                                                                                                                                                       |
| `deduplicationStoreName` | `"prace-za-rohem-seen-jobs"` | Named Key-Value Store used when `deduplicateAcrossRuns: true`.                                                                                                                                                                     |
| `maxItems`               | `100`                        | Maximum number of normalized job records to return (`1`–`50000`).                                                                                                                                                                  |
| `pageLimit`              | `50`                         | Results per API page (`1`–`50`).                                                                                                                                                                                                   |
| `maxConcurrency`         | `4`                          | Maximum concurrent HTTP requests (`1`–`8`).                                                                                                                                                                                        |
| `requestDelayMs`         | `500`                        | Minimum per-host spacing in milliseconds (`350`–`5000`).                                                                                                                                                                           |
| `proxyConfiguration`     | No proxy                     | Optional proxy configuration (not required for normal polite runs).                                                                                                                                                                |

### Input Examples

#### 1. Local geo-radius search (Brno within 20 km)

```json
{
	"searchQueries": ["skladník", "řidič"],
	"locations": ["Brno"],
	"radiusKm": 20,
	"employmentTypes": ["full-time"],
	"salaryMin": 38000,
	"salaryPeriod": "month",
	"sortBy": "time",
	"includeDetails": true,
	"maxItems": 100
}
```

#### 2. Nationwide export with 14-region partitioning and ARES/Atmoskop enrichments

```json
{
	"searchQueries": ["operátor výroby"],
	"partitionByRegion": true,
	"onlyDirectEmployers": true,
	"includeDetails": true,
	"includeCompanyInfo": true,
	"includeEmployerRating": true,
	"maxItems": 2000
}
```

#### 3. Scheduled daily feed (new jobs only, no duplicates)

```json
{
	"searchQueries": ["elektrikář", "technik údržby"],
	"regions": ["hlavni-mesto-praha", "stredocesky-kraj"],
	"publishedWithinDays": 2,
	"sortBy": "time",
	"deduplicateAcrossRuns": true,
	"deduplicationStoreName": "prace-za-rohem-seen-jobs",
	"maxItems": 300
}
```

## Output Example

```json
{
	"jobId": "PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde",
	"url": "https://www.pracezarohem.cz/dl/jd/PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde",
	"canonicalUrl": "https://www.pracezarohem.cz/dl/jd/PZRG-a1b2c3d4-e5f6-4789-8012-3456789abcde",
	"title": "Řidič dodávky B – rozvoz zboží",
	"company": "Moravia Express a.s.",
	"companyWebsite": "https://www.moraviaexpress.cz",
	"isAgency": false,
	"isPromoted": false,
	"location": "Brno-Slatina",
	"locationDetail": "Tuřanka 1222/115, Brno-Slatina",
	"latitude": 49.1762,
	"longitude": 16.6845,
	"distanceKm": 5.4,
	"distanceText": "5,4 km",
	"salaryRaw": "42 000 – 48 000 Kč / měsíc",
	"salaryMin": 42000,
	"salaryMax": 48000,
	"salaryCurrency": "CZK",
	"salaryPeriod": "month",
	"employmentTypes": ["full-time"],
	"educationLevel": "secondary",
	"descriptionShort": "Řidič sk. B v Brně, návrat každý den domů.",
	"descriptionText": "Pravidelné trasy po Jihomoravském kraji, služební vůz a telefon.",
	"atmoskop": {
		"employerSatisfaction": 78,
		"numberOfReviews": 12,
		"stars": 3.9,
		"url": "https://www.atmoskop.cz/nazory-na-zamestnavatele/10002"
	},
	"companyIco": "25568912",
	"companyLegalForm": "121",
	"companyAddress": "Tuřanka 1222/115, Slatina, 627 00 Brno",
	"companyNace": ["49410"],
	"employerRating": {
		"overallScore": 78,
		"reviewCount": 12,
		"subScores": {
			"Mzda a benefity": 76,
			"Pracovní atmosféra": 80
		},
		"sourceUrl": "https://www.atmoskop.cz/nazory-na-zamestnavatele/10002"
	},
	"contactName": null,
	"contactEmails": [],
	"contactPhones": [],
	"publishedAt": "2026-12-02T08:15:00.000Z",
	"validThrough": "2027-01-01T21:59:59.000Z",
	"sourceQuery": "řidič",
	"sourceRegion": null,
	"scrapedAt": "2026-12-03T11:30:00.000Z"
}
```

## Pricing & Pay-Per-Event (PPE)

On Apify Cloud, this Actor uses Pay-Per-Event metering (respecting your run's `maxTotalChargeUsd` limit):

| Event             | When Charged                                                                                                 | Suggested Price                     |
| :---------------- | :----------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| `actor-start`     | Once when the Actor run starts.                                                                              | `$0.005`                            |
| `job-listing`     | Once per normalized job listing saved to the dataset (`includeDetails` does not add extra charges).          | `$0.002` (`$2.00 / 1,000` listings) |
| `company-info`    | Opt-in (`includeCompanyInfo: true`): once per unique enriched company via ARES (cache hits are free).        | `$0.001` (`$1.00 / 1,000` lookups)  |
| `employer-rating` | Opt-in (`includeEmployerRating: true`): once per unique enriched company via Atmoskop (cache hits are free). | `$0.0015` (`$1.50 / 1,000` lookups) |

Filtered-out listings, skipped cross-run duplicates, and `RUN_SUMMARY` are never charged.

## Frequently Asked Questions (FAQs)

### Why do IT keywords (e.g., `javascript`, `react`) return fewer results than on Jobs.cz?

Práce za Rohem focuses primarily on local, blue-collar, logistics, manufacturing, retail, and service roles across Czechia (~20,700 active listings total). White-collar software engineering listings are a small fraction of its catalog; for broad IT coverage, use the **Jobs.cz Scraper**.

### What happens if a query has more than 5,050 results?

Práce za Rohem's search backend enforces a hard offset ceiling of `start <= 5000` (5,050 listings at `pageLimit: 50`). This Actor stops cleanly before exceeding `5000`, logs a warning in `RUN_SUMMARY`, and lets you enable `partitionByRegion: true` to split the search across all 14 Czech regions (`kraje`).

### Are duplicate companies charged multiple times for ARES or Atmoskop enrichments?

No. Both enrichers cache results in memory per normalized company name during the run. If the same employer has 15 job listings in one run, ARES and Atmoskop are each queried and charged at most once.

### How is personal data (GDPR) handled?

By default (`extractContacts: false`), all recruiter names, emails, phone numbers, and contact details embedded in job descriptions are redacted before saving. Only set `extractContacts: true` if you have a documented legal basis under GDPR.

### Do I need proxies?

No. The Actor works without proxies using conservative rate limiting (`maxConcurrency: 4`, `requestDelayMs: 500` with jitter) and honors `Retry-After` headers automatically.

### How do I avoid duplicate listings across scheduled runs?

Enable `deduplicateAcrossRuns: true` and keep a consistent `deduplicationStoreName` (default `prace-za-rohem-seen-jobs`). Previously extracted `jobId`s are persisted in that Key-Value Store and skipped on future runs.

## Security & Architecture Matrix (STRIDE / OWASP Top 10 / SOLID / Low-Memory)

| Control                                                | Threat / Standard                            | Implementation & Verification                                                                                                                                                                                                                                                                                  |
| :----------------------------------------------------- | :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host allowlist + DNS IP block + redirect revalidation  | OWASP A10 (SSRF), STRIDE Spoofing/EoP        | `assertSafeTargetUrl`, `assertSafeResolvedAddress`, `assertSafeRedirectTarget` (`pracezarohem.cz`, opt-in `ares.gov.cz` & `www.atmoskop.cz` only; IPv4/IPv6 private/loopback/link-local blocked) — `packages/scraper-core/src/security.test.ts`, `packages/prace-za-rohem-actor/src/scraper/apiClient.test.ts` |
| Strict Effect v4 Schema validation + HTML sanitization | OWASP A03 (Injection), STRIDE Tampering      | `parsePraceZaRohemInputEffect`, normalized plain-text descriptions, CSV formula neutralization — `packages/prace-za-rohem-actor/src/scraper/{contracts,normalizer}.test.ts`                                                                                                                                    |
| 2 MiB response cap + pagination ceiling + PPE halt     | STRIDE DoS, OWASP A04                        | `readResponseTextWithLimit`, `start <= 5000` hard ceiling guard, `FriendlyRateLimiter`, `ChargeMeter` + TLA+ model checking — `packages/prace-za-rohem-actor/src/scraper/orchestrator.test.ts`                                                                                                                 |
| GDPR contact redaction & zero-secret logging           | OWASP A02/A09, STRIDE Info Disclosure        | `extractContacts: false` default redacts recruiter names/emails/phones before save; proxy creds via `NODE_USE_ENV_PROXY=1` never logged — `packages/prace-za-rohem-actor/src/scraper/{orchestrator,enrichers}.test.ts`                                                                                         |
| Deep-module SOLID ports & bounded memory               | Performance (≤512 MB default), SOLID DIP/SRP | Streaming `onRecord` (`Actor.pushData`) callback, in-run ARES/Atmoskop dedup cache, zero `apify` imports in `dist-sdk/` (`bun run verify:sdk`)                                                                                                                                                                 |
