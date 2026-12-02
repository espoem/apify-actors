# Architecture Reference — Jobs.cz Apify Actor & Deep-Module SDK

This document defines the system boundaries, Effect v4 service graph, bilingual Jobs.cz (`cs`/`en`) strategy, and operational state machines. Keep these Mermaid diagrams synchronized with `packages/jobs-cz-actor/src/scraper/` on every architectural change (see `AGENTS.md`).

---

## 1. Deep-Module Public API Summary

Every module hides high internal complexity behind a minimal, strictly typed public surface exported through `packages/jobs-cz-actor/src/scraper/index.ts`.

| Deep Module                                                                                    | Public Exports                                                                                                        | Complexity Encapsulated                                                                                                                       |
| :--------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Contracts & Errors** (`contracts.ts`, `errors.ts`)                                        | `parseActorInput`, `parseActorInputEffect`, `JobsCzActorInputSchema`, `NormalizedJobRecord`, `Data.TaggedError` types | Effect v4 `Schema` decoding, default normalization, strict numeric/string bounds, typed error channels                                        |
| **2. Security & Friendly Pacing** (`security.ts`, `rateLimiter.ts`)                            | `assertSafeTargetUrl`, `isPrivateOrReservedIp`, `recordsToCsv`, `FriendlyRateLimiter`                                 | SSRF host/IP/protocol blocking, ReDoS-safe bounds, CSV formula neutralization, jittered per-host rate limiting, `Retry-After` parsing         |
| **3. Search URL & Facet Compiler** (`urlCompiler.ts`)                                          | `buildSearchUrls`, `classifyJobsCzUrl`, `matchesFacetFilters`, `resolveLanguagePlan`                                  | Czech (`/prace/`) & English (`/en/jobs/`) mutation routing, Czech diacritic slugging, query facets, deterministic post-parse filtering        |
| **4. Multi-Template Extractor** (`extractors.ts`)                                              | `extractSearchPage`, `extractJobDetail`, `composeNormalizedJobRecord`                                                 | 4-tier fallback chain (`json-ld` → `jobs-standard` → `branded-microsite` → `external-ats`), bilingual card parsing, canonicalization          |
| **5. Normalizers & Enrichment** (`normalizers.ts`)                                             | `normalizeSalary`, `normalizePublishedDate`, `extractRecruiterContacts`, `normalizeWorkMode`                          | Czech/English salary strings (`Kč/měsíc`, `Kč/hod`, `EUR`), relative dates (`dnes`, `včera`, `3 days ago`), email/phone filtering             |
| **6. Orchestrator & Apify v4 Adapter** (`orchestrator.ts`, `guardrails.ts`, `apifyAdapter.ts`) | `runJobsCzScrape`, `runJobsCzScrapeEffect`, `runApifyActor`, `DeduplicationStore`, `ChargeMeter`                      | Crawlee v4 `CheerioCrawler`, bilingual fallback orchestration, cross-run `jobId` dedup, incremental cutoff, Apify `Actor.charge()` PPE limits |

---

## 2. System Context Diagram

```mermaid
flowchart LR
	User[Apify User / SDK Caller / SolidJS 2 Workbench UI] -->|Validated Input JSON| API[Public SDK Entrypoint]
	API --> Compiler[Search URL & Facet Compiler]
	Compiler -->|CZ /prace/ & EN /en/jobs/ URLs| Security[STRIDE & SSRF URL Guard]
	Security --> Limiter[Friendly Rate Limiter]
	Limiter -->|Polite HTTP + Proxy| Crawler[Crawlee v4 CheerioCrawler]
	Crawler -->|HTML / JSON-LD| JobsCz[(Jobs.cz CZ & EN)]
	Crawler -->|SSRF-Checked External Fetch| ATS[(Employer Microsites & External ATS)]
	Crawler --> Extractor[4-Tier Extraction & Bilingual Normalizers]
	Extractor --> Guardrails[Dedup · Incremental Cutoff · MaxItems · PPE]
	Guardrails --> Dataset[(Apify Dataset / Normalized JSON & CSV)]
	Guardrails --> KVS[(Key-Value Store: RUN_SUMMARY & Seen IDs)]
```

---

## 3. Deep-Module & Effect v4 Layer Dependency Graph

```mermaid
flowchart TD
	subgraph Entrypoints["Entrypoints"]
		A1["packages/jobs-cz-actor/src/actor/main.ts\nApify Cloud / CLI"]
		A2["apps/workbench/server.ts\nFastify v5 + Vite+ Workbench API"]
		A3["packages/jobs-cz-actor/src/scraper/index.ts\nPublic TypeScript SDK / vp pack"]
	end

	subgraph EffectV4["Effect v4 Service & Layer Core"]
		L1["Contracts & Schema Validation\nData.TaggedError + Schema"]
		L2["Security Guard Layer\nSSRF + IP Blocklist + CSV Neutralizer"]
		L3["FriendlyRateLimiter Service\nContext.Service + Jitter + Retry-After"]
		L4["Guardrails Layer\nDeduplicationStore + ChargeMeter"]
	end

	subgraph Domain["Pure Extraction & Compilation"]
		D1["urlCompiler.ts\nCZ/EN URLs + Facet Matcher"]
		D2["extractors.ts\n4-Tier Cheerio Engine"]
		D3["normalizers.ts\nBilingual Salary / Date / Contacts"]
	end

	subgraph Runtime["Execution & Platform"]
		R1["orchestrator.ts\nCrawlee v4 CheerioCrawler"]
		R2["apifyAdapter.ts\nApify v4 Actor Lifecycle + PPE"]
	end

	A1 --> R2
	A2 --> A3
	A3 --> R1
	R2 --> R1
	R1 --> L1
	R1 --> L2
	R1 --> L3
	R1 --> L4
	R1 --> D1
	R1 --> D2
	D2 --> D3
```

---

## 4. Crawl, Bilingual Fallback & Friendly Rate-Limit State Machine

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

## 5. Four-Tier Multi-Template Extraction Sequence

```mermaid
sequenceDiagram
	participant Orch as Crawl Orchestrator
	participant Sec as SSRF Security Guard
	participant Ext as Multi-Template Extractor
	participant Norm as Bilingual Normalizers
	participant PPE as ChargeMeter & Dataset

	Orch->>Sec: assertSafeTargetUrl(detailUrl, policy)
	Sec-->>Orch: Verified HTTPS Public Target
	Orch->>Ext: extractJobDetail(html, url, languageHint)
	Ext->>Ext: Tier 1: Parse JSON-LD JobPosting
	Ext->>Ext: Tier 2: Overlay Jobs.cz Standard DOM (benefits, geo, recruiter)
	alt Branded Employer Microsite Detected
		Ext->>Ext: Tier 3: Parse Microsite Semantic Sections & OG Meta
	else External ATS Redirect Detected
		Ext->>Ext: Tier 4: Parse External ATS Generic Job Heuristics
	end
	Ext->>Norm: normalizeSalary + normalizeDate + extractContacts (CZ & EN)
	Norm-->>Ext: NormalizedJobRecord
	Ext-->>Orch: Complete Record + SourceTemplate Tag
	Orch->>PPE: pushData(record) & charge('job-listing-scraped')
	alt External ATS Enriched
		Orch->>PPE: charge('external-ats-enriched')
	end
	PPE-->>Orch: Continue or Halt on eventChargeLimitReached
```
