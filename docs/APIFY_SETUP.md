# Apify Setup & Deployment Guide

This guide covers local bootstrapping with **`mise`** and **`hk`**, running both **Jobs.cz** (`@espoem/jobs-cz-actor`) and **Práce za Rohem** (`@espoem/prace-za-rohem-actor`) locally, launching the multi-actor **Workbench**, configuring **Pay-Per-Event (PPE)** monetization, and deploying to Apify Cloud.

---

## 1. Prerequisites & Toolchain Bootstrap (`mise` + `hk` + `Vite+`)

Runtime binaries are pinned in `mise.toml`, Git hooks are managed via `hk.pkl`, and formatting, type-aware linting, testing, and SDK bundling are configured via `vite-plus` (`vp`).

```bash
# 1. Install mise (if not already installed)
curl https://mise.run | sh

# 2. Install pinned Node 26, bun, hk, and apify-cli
mise install

# 3. Install workspace dependencies and activate hk Git hooks
mise run setup

# 4. Run full monorepo verification gate (Oxfmt, type-aware Oxlint, typecheck, Vitest, TLA+)
mise run check

# 5. Model-check all 5 production-wired TLA+ specs directly
mise run verify-tla

# 6. Bundle both actor TypeScript SDKs (ESM + .d.ts) via vp pack
mise run pack
```

> [!NOTE]
> **Git Hook Enforcement (`hk.pkl`)**: `pre-commit` runs `vp-fmt` (hard tabs via `useTabs: true`) and `vp-check`. `pre-push` runs `vp-check`, `vp-test`, and `verify-tla` (`bun run verify:tla`) across all four workspace packages.

---

## 2. Local Development Modes

### Mode A: Multi-Actor Workbench UI

Launch the Fastify v5 + SolidJS 2.x Workbench on `http://localhost:3000`:

```bash
mise run workbench
# or
bun run dev
```

From the Workbench you can:

- Switch between **Jobs.cz** (`jobs-cz`) and **Práce za Rohem** (`prace-za-rohem`) actors via the top actor selector, with isolated state per actor.
- Configure Jobs.cz facets (keywords, locations, radius, salary floor, work mode, CZ/EN language mutation, fallback) or Práce za Rohem filters (locations, Czech regions, radius, employment types, `partitionByRegion`, opt-in `extractContacts`, opt-in ARES `includeCompanyInfo`, opt-in Atmoskop `includeEmployerRating`).
- Preview compiled target URLs, pagination ceiling warnings (`start <= 5000`), and validated Input Schema JSON in real time.
- Execute deterministic **Fixture Mode** scrapes (zero external HTTP calls) or **Live** scrapes, inspect normalized dataset rows, export formula-safe CSV/JSON, and view rendered Mermaid docs.

### Mode B: Local Apify Actor CLI Execution

#### Jobs.cz Actor (`@espoem/jobs-cz-actor`)

Create `storage/key_value_stores/default/INPUT.json`:

```json
{
	"searchQueries": ["TypeScript", "Backend Developer"],
	"locations": ["Praha", "Brno"],
	"radiusKm": 20,
	"languageMutation": "auto",
	"fallbackToAlternateLanguage": true,
	"publishedWithinDays": 14,
	"maxItems": 50,
	"followExternalAts": true,
	"extractContacts": false,
	"maxConcurrency": 8,
	"requestDelayMs": 350
}
```

Run locally:

```bash
mise run actor-run
# or
bun run start:jobs-cz
# backwards-compatible alias:
bun run start:actor
# or via Apify CLI:
cd packages/jobs-cz-actor && apify run
```

#### Práce za Rohem Actor (`@espoem/prace-za-rohem-actor`)

Create `storage/key_value_stores/default/INPUT.json`:

```json
{
	"searchQueries": ["Skladník"],
	"locations": ["Praha"],
	"radiusKm": 15,
	"partitionByRegion": false,
	"includeDetails": true,
	"extractContacts": false,
	"includeCompanyInfo": false,
	"includeEmployerRating": false,
	"maxItems": 50,
	"maxConcurrency": 4,
	"requestDelayMs": 500
}
```

Run locally:

```bash
mise run actor-run-pzr
# or
bun run start:prace-za-rohem
# or via Apify CLI:
cd packages/prace-za-rohem-actor && apify run
```

Both actors write outputs to:

- `storage/datasets/default/*.json` — Normalized job records.
- `storage/key_value_stores/default/RUN_SUMMARY` — Structured telemetry, enrichment/template counts, rate-limit events, and itemized PPE charge ledger.

Crawlee v4 (`@crawlee/fs-storage`) writes local key-value store records under their exact extensionless key name alongside a `.__metadata__.json` file (`application/json`); `INPUT.json` works because `Actor.getInput()` applies a local convenience fallback.

---

## 3. Deploying to Apify Cloud

```bash
# Authenticate with your Apify personal API token (never commit tokens)
apify login

# Deploy Jobs.cz Actor
cd packages/jobs-cz-actor && apify push

# Deploy Práce za Rohem Actor (see ADR-0001 legal gate below before public Store release)
cd packages/prace-za-rohem-actor && apify push
```

> [!IMPORTANT]
> **ADR-0001 Legal Gate for Práce za Rohem**: Do not publish `prace-za-rohem-scraper` publicly on the Apify Store without explicit human legal sign-off or written consent from Alma Career (`letstalk@almacareer.com`). See [docs/adr/0001-prace-za-rohem-tos-compliance-gate.md](adr/0001-prace-za-rohem-tos-compliance-gate.md).

Each actor package ships its own `.actor/` manifest bundle (`actor.json`, `input_schema.json`, `output_schema.json`, `dataset_schema.json`, `key_value_store_schema.json`) and Node 26 `Dockerfile` (`minMemoryMbytes: 256`, `defaultMemoryMbytes: 512`, `maxMemoryMbytes: 1024`).

---

## 4. Proxy & Friendly Rate-Limiting Configuration

Both Jobs.cz and Práce za Rohem serve Czech audiences and enforce polite rate thresholds:

- **Recommended Proxy Group**: Apify Residential or Czech Datacenter proxies (`countryCode: "CZ"`) when scaling beyond 200 listings per run.
- **Friendly Defaults**: `requestDelayMs: 350` and `maxConcurrency: 8` on Jobs.cz; `requestDelayMs: 500` and `maxConcurrency: 4` on Práce za Rohem, with randomized jitter and `500ms` minimum spacing for external ARES and Atmoskop enrichments (`PZR_ENRICHMENT_MIN_DELAY_MS`).
- Never increase `maxConcurrency` above `10` without dedicated proxy pools, and never bypass `FriendlyRateLimiter`.

---

## 5. Pay-Per-Event (PPE) Monetization Setup

Register the exact event names in **Apify Console -> Actor -> Publication & Monetization -> Pay per event**. When running on Apify Cloud (`Actor.isAtHome()`), `enablePayPerEvent` is forced `true` on both actors (`enablePayPerEvent` is omitted from Jobs.cz `input_schema.json`, and exposed for local runs on Práce za Rohem while `Actor.isAtHome()` overrides it to `true`). Both actors halt gracefully as soon as `Actor.charge()` reports `eventChargeLimitReached: true`.

### Jobs.cz Actor Events (`packages/jobs-cz-actor/src/scraper/guardrails.ts`)

| Event Name              | Trigger Condition                                                                               | Suggested Unit       |
| :---------------------- | :---------------------------------------------------------------------------------------------- | :------------------- |
| `job-listing-scraped`   | Charged once per validated, deduplicated `NormalizedJobRecord` before pushing to the dataset    | Per 1 job record     |
| `external-ats-enriched` | Charged when an off-domain branded microsite or external ATS page yields enriched detail fields | Per 1 ATS enrichment |

### Práce za Rohem Actor Events (`packages/prace-za-rohem-actor/src/scraper/contracts.ts`)

| Event Name        | Trigger Condition                                                                                                                                                        | Suggested Unit               |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| `actor-start`     | Charged once at actor run initialization                                                                                                                                 | Per 1 run start              |
| `job-listing`     | Charged once per validated, deduplicated `PraceZaRohemJobRecord` before pushing to the dataset                                                                           | Per 1 job record             |
| `company-info`    | Opt-in (`includeCompanyInfo: true`): charged once per unique normalized company queried against ARES (`ares.gov.cz`); cached hits within the same run are free           | Per 1 unique company lookup  |
| `employer-rating` | Opt-in (`includeEmployerRating: true`): charged once per unique employer rating page fetched from Atmoskop (`www.atmoskop.cz`); cached hits within the same run are free | Per 1 unique employer lookup |

---

## 6. Scheduling Incremental Runs

To run a daily delta monitor without duplicates on either actor:

1. Create an **Apify Schedule** (e.g., `0 7 * * *` Europe/Prague).
2. Set `publishedWithinDays: 2`, `sortBy: "date"` (Jobs.cz) or `sortBy: "time"` (Práce za Rohem), `deduplicateAcrossRuns: true`, and a dedicated `deduplicationStoreName` (`jobs-cz-seen-ids` or `prace-za-rohem-seen-jobs`).
3. Connect an Apify Webhook on `ACTOR.RUN.SUCCEEDED` to ingest newly pushed dataset items into your warehouse or ATS.
