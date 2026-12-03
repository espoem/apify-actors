# Architecture Reference — Multi-Actor Apify Monorepo & Deep-Module SDKs

This document defines the workspace boundaries, shared Effect v4 primitives, actor deep modules, production-wired `tla-ts` specifications, and multi-actor Workbench architecture across `@espoem/scraper-core`, `@espoem/jobs-cz-actor`, `@espoem/prace-za-rohem-actor`, and `@espoem/jobs-cz-workbench`. Keep these tables and Mermaid diagrams synchronized with the source tree on every architectural change (see `AGENTS.md`).

---

## 1. Monorepo Package & Deep-Module Summary

Every actor package exposes a narrow, typed public surface from `src/scraper/index.ts` and delegates shared infrastructure (errors, SSRF/DNS security, friendly rate limiting, deduplication, and PPE metering) to `@espoem/scraper-core`.

| Package / Deep Module                                                                                               | Public Exports                                                                                                                                                                                                                                                         | Complexity Encapsulated                                                                                                                                                                                                                            |
| :------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`@espoem/scraper-core`** (`errors.ts`, `security.ts`, `rateLimiter.ts`, `guardrails.ts`, `invariants.ts`)         | `ScraperDomainError` (`Data.TaggedError` union), `assertSafeTargetUrl`, `assertSafeResolvedAddress`, `assertSafeRedirectTarget`, `readResponseTextWithLimit`, `recordsToCsv`, `FriendlyRateLimiter`, `DeduplicationStore`, `ChargeMeter`, shared TLA+ guard predicates | HTTPS-only host allowlists, `node:dns/promises` DNS-rebinding IP blocklist, manual redirect validation, 2 MB response size cap, CSV formula neutralization, jittered per-host pacing with `Retry-After` backoff, charge-before-push PPE accounting |
| **`@espoem/jobs-cz-actor` — Contracts & URL Compiler** (`contracts.ts`, `urlCompiler.ts`)                           | `parseActorInput`, `parseActorInputEffect`, `NormalizedJobRecord`, `buildSearchUrls`, `classifyJobsCzUrl`, `matchesFacetFilters`, `resolveLanguagePlan`                                                                                                                | Effect v4 `Schema` decoding, Czech (`/prace/`) and English (`/en/jobs/`) mutation routing, Czech diacritic slugging, query facet compilation, post-parse filtering                                                                                 |
| **`@espoem/jobs-cz-actor` — Extractors & Normalizers** (`extractors.ts`, `capybara.ts`, `normalizers.ts`)           | `extractSearchPage`, `extractJobDetail`, `extractCapybaraJobDetail`, `composeNormalizedJobRecord`, `normalizeSalary`, `normalizePublishedDate`, `normalizeExpiryDate`, `extractRecruiterContacts`, `normalizeWorkMode`                                                 | 4-tier fallback chain (`json-ld` -> `jobs-standard` -> `branded-microsite` -> `external-ats`), single-pass Cheerio DOM reuse, Capybara GraphQL widget decoding, bilingual salary/date/contact normalization                                        |
| **`@espoem/jobs-cz-actor` — Orchestrator & Adapter** (`orchestrator.ts`, `apifyAdapter.ts`, `invariants.ts`)        | `runJobsCzScrape`, `runJobsCzScrapeEffect`, `runApifyActor`                                                                                                                                                                                                            | Crawlee v4 `CheerioCrawler`, `uniqueKey` deduplication, alternate-language fallback, charge-before-push PPE enforcement, `RUN_SUMMARY` telemetry                                                                                                   |
| **`@espoem/prace-za-rohem-actor` — Contracts & API Client** (`contracts.ts`, `apiClient.ts`)                        | `parsePraceZaRohemInput`, `parsePraceZaRohemInputEffect`, `PraceZaRohemJobRecord`, `PZR_PPE_EVENTS`, `buildPzrSearchUrl`, `buildPzrDetailUrl`, `compilePzrTargetUrls`, `fetchPzrSearchPageEffect`, `fetchPzrAdvertDetailEffect`, `PZR_CZECH_REGIONS`                   | Effect v4 `Schema` decoding, JSON REST client for `www.pracezarohem.cz/backend-api/web/*`, Czech region taxonomy (14 regions), strict host allowlist, manual redirect and DNS-rebinding guards                                                     |
| **`@espoem/prace-za-rohem-actor` — Normalizer & Enrichers** (`normalizer.ts`, `enrichers.ts`)                       | `normalizePzrJobRecord`, `parsePzrSalary`, `redactContactsInText`, `makeAresEnricher`, `makeAtmoskopEnricher`, `parseAtmoskopDetailHtml`, `normalizeCompanyCacheKey`                                                                                                   | Default recruiter PII redaction (`extractContacts: false`), salary/HTML normalization, opt-in ARES (`ares.gov.cz`) and Atmoskop (`www.atmoskop.cz`) enrichers with per-run caching, 500 ms spacing, and PPE billing                                |
| **`@espoem/prace-za-rohem-actor` — Orchestrator & Adapter** (`orchestrator.ts`, `apifyAdapter.ts`, `invariants.ts`) | `runPraceZaRohemScrape`, `runPraceZaRohemScrapeEffect`, `runPraceZaRohemActor`, `resolvePzrActorRuntimeInput`                                                                                                                                                          | Offset pagination (`start <= 5000`), opt-in `partitionByRegion` sharding, fixture transport support, `actor-start` / `job-listing` / enrichment PPE charging                                                                                       |
| **`@espoem/jobs-cz-workbench`** (`server.ts`, `state.ts`, `invariants.ts`, `App.tsx`)                               | `ACTOR_REGISTRY` Fastify v5 bridge, `WorkbenchState` discriminated union & pure reducer, `exceedsPzrPaginationCeiling`                                                                                                                                                 | Multi-actor switcher (`jobs-cz` and `prace-za-rohem`), live/fixture execution, preview compilation, CSV/JSON export, live Mermaid doc viewer                                                                                                       |

---

## 2. System Context Diagram

```mermaid
flowchart LR
	User["Apify User / SDK Caller / SolidJS 2 Workbench"] -->|Validated Input JSON| Bridge["Public SDKs & Fastify v5 ActorRegistry"]
	Bridge --> Core["@espoem/scraper-core\nSSRF + DNS Guard · Rate Limiter · Dedup · PPE"]
	Core -->|CZ /prace/ & EN /en/jobs/ HTML| JobsCz[("Jobs.cz & Capybara Microsites")]
	Core -->|SSRF-Checked External Fetch| ATS[("External ATS")]
	Core -->|JSON REST API| Pzr[("Prace za Rohem API")]
	Core -->|Opt-in Cached Enrichment| External[("ARES & Atmoskop")]
	JobsCz --> Pipelines["Normalizers, Redaction & Guardrails"]
	ATS --> Pipelines
	Pzr --> Pipelines
	External --> Pipelines
	Pipelines --> Dataset[("Apify Dataset / JSON & Formula-Safe CSV")]
	Pipelines --> KVS[("Key-Value Store: RUN_SUMMARY & Seen IDs")]
```

---

## 3. Workspace & Effect v4 Layer Dependency Graph

```mermaid
flowchart TD
	subgraph Entrypoints["Entrypoints & UI"]
		A1["packages/jobs-cz-actor/src/actor/main.ts"]
		A2["packages/prace-za-rohem-actor/src/actor/main.ts"]
		A3["apps/workbench/server.ts\nFastify v5 ActorRegistry + SolidJS 2.x"]
	end

	subgraph Actors["Actor Deep Modules (vp pack SDKs)"]
		J1["@espoem/jobs-cz-actor\nurlCompiler · extractors · capybara · normalizers · orchestrator"]
		P1["@espoem/prace-za-rohem-actor\napiClient · normalizer · enrichers · orchestrator"]
	end

	subgraph SharedCore["@espoem/scraper-core (Effect v4 Services & Layers)"]
		C1["errors.ts\nData.TaggedError"]
		C2["security.ts\nSSRF · DNS Lookup · Redirects · 2 MB Cap · CSV"]
		C3["rateLimiter.ts\nFriendlyRateLimiter Context.Service"]
		C4["guardrails.ts\nDeduplicationStore · ChargeMeter"]
		C5["invariants.ts\nShared TLA+ Guard Predicates"]
	end

	A1 --> J1
	A2 --> P1
	A3 --> J1
	A3 --> P1
	J1 --> C1
	J1 --> C2
	J1 --> C3
	J1 --> C4
	J1 --> C5
	P1 --> C1
	P1 --> C2
	P1 --> C3
	P1 --> C4
	P1 --> C5
```

---

## 4. Production-Wired `tla-ts` Formal Verification Specs

All five TLA+ models import and verify the same TypeScript guard predicates executed at runtime in production. Run `bun run verify:tla` (enforced by `hk` on `pre-push`) to model-check every spec with `-deadlock`.

| Spec File                                                                     | Production Guard Module                                   | Verified Safety Invariants                                                                                                                                                       |
| :---------------------------------------------------------------------------- | :-------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/scraper-core/src/specs/rateLimiter.tla.ts`                          | `packages/scraper-core/src/invariants.ts`                 | Monotonic per-host slot spacing, bounded exponential backoff (`MAX_RETRY_AFTER_MS`), response size ceiling, redirect hop cap                                                     |
| `packages/jobs-cz-actor/src/scraper/specs/crawlPipeline.tla.ts`               | `packages/jobs-cz-actor/src/scraper/invariants.ts`        | Charge-before-push PPE ordering, `extracted <= maxItems`, bounded page enqueueing, no writes after charge limit reached                                                          |
| `packages/jobs-cz-actor/src/scraper/specs/capybaraRedirect.tla.ts`            | `packages/jobs-cz-actor/src/scraper/invariants.ts`        | Bounded redirect hops for `*.jobs.cz` branded microsites, zero unallowlisted off-domain hops                                                                                     |
| `packages/prace-za-rohem-actor/src/scraper/specs/praceZaRohemPipeline.tla.ts` | `packages/prace-za-rohem-actor/src/scraper/invariants.ts` | `start <= 5000` pagination offset ceiling, bounded 14-region partitioning, zero recruiter PII emission when `extractContacts` is `false`, cached enrichments never double-charge |
| `apps/workbench/src/workbench/specs/multiActorSwitch.tla.ts`                  | `apps/workbench/src/workbench/invariants.ts`              | Explicit actor-switch state isolation (switching between `jobs-cz` and `prace-za-rohem` resets stale previews/results and blocks concurrent invalid transitions)                 |

---

## 5. Crawl, Bilingual Fallback & Friendly Rate-Limit State Machine (Jobs.cz)

```mermaid
stateDiagram-v2
	[*] --> ValidatingInput
	ValidatingInput --> FailedValidation: Invalid Schema / Unsafe URL
	ValidatingInput --> CompilingSearchPlan: Valid Input

	CompilingSearchPlan --> CrawlingPrimaryMutation: Primary CZ or EN Plan Ready
	CrawlingPrimaryMutation --> FriendlyThrottle: Per-Host Delay + Jitter
	FriendlyThrottle --> FetchingPage: Token Granted

	FetchingPage --> BackoffRetry: HTTP 429 or 5xx (Respect Retry-After)
	BackoffRetry --> FriendlyThrottle: Exponential Delay Elapsed
	FetchingPage --> ExtractingListing: HTTP 200 OK

	ExtractingListing --> EnrichingExternalAts: Off-Domain Redirect & followExternalAts
	EnrichingExternalAts --> ApplyingGuardrails: SSRF Check Passed
	ExtractingListing --> ApplyingGuardrails: Native Jobs.cz Detail

	ApplyingGuardrails --> BudgetCapReached: maxItems or PPE Limit Hit
	ApplyingGuardrails --> CrawlingPrimaryMutation: More Pages Within Window
	ApplyingGuardrails --> EvaluatingLanguageFallback: Primary Queue Exhausted

	EvaluatingLanguageFallback --> CrawlingAlternateMutation: Sparse Results & fallbackToAlternateLanguage
	CrawlingAlternateMutation --> ExtractingListing: Alternate EN/CZ Page
	EvaluatingLanguageFallback --> PersistingSummary: Target Met or Fallback Done

	BudgetCapReached --> PersistingSummary
	PersistingSummary --> Completed
	Completed --> [*]
	FailedValidation --> [*]
```

---

## 6. Four-Tier Multi-Template Extraction Sequence (Jobs.cz)

```mermaid
sequenceDiagram
	participant Orch as Crawl Orchestrator
	participant Sec as SSRF & DNS Guard
	participant Ext as Multi-Template Extractor
	participant Norm as Bilingual Normalizers
	participant PPE as ChargeMeter & Dataset

	Orch->>Sec: assertSafeTargetUrl + assertSafeResolvedAddress
	Sec-->>Orch: Verified HTTPS Public Target
	Orch->>Ext: extractJobDetail(html, url, languageHint)
	Ext->>Ext: Tier 1: Parse JSON-LD JobPosting
	Ext->>Ext: Tier 2: Overlay Jobs.cz Standard DOM (benefits, geo, recruiter)
	alt Branded Employer Microsite Detected
		Ext->>Ext: Tier 3: Parse Microsite Semantic Sections / Capybara GraphQL
	else External ATS Redirect Detected
		Ext->>Ext: Tier 4: Parse External ATS Generic Job Heuristics
	end
	Ext->>Norm: normalizeSalary + normalizeDate + extractContacts (CZ & EN)
	Norm-->>Ext: NormalizedJobRecord
	Ext-->>Orch: Complete Record + SourceTemplate Tag
	Orch->>PPE: charge('job-listing-scraped') before pushData(record)
	alt External ATS Enriched
		Orch->>PPE: charge('external-ats-enriched')
	end
	PPE-->>Orch: Continue or Halt on eventChargeLimitReached
```
