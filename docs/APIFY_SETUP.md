# Apify Setup & Deployment Guide

This guide walks through local environment bootstrapping with **`mise`** and **`hk`**, running the **Jobs.cz Scraper** locally, configuring **Apify v4 / Crawlee v4**, enabling **Pay-Per-Event (PPE)** monetization, and deploying to the Apify Console.

---

## 1. Prerequisites & Toolchain Bootstrap (`mise` + `hk` + `Vite+`)

Runtime binaries are pinned in `mise.toml`, Git hooks are managed via `hk.pkl`, and formatting, type-aware linting, testing, and SDK packaging are consolidated inside `vite.config.ts` via `vite-plus` (`vp`).

```bash
# 1. Install mise (if not already installed)
curl https://mise.run | sh

# 2. Install pinned Node 26, bun, hk, and apify-cli
mise install

# 3. Install project dependencies (including vite-plus) and activate hk Git hooks
mise run setup

# 4. Run full Vite+ verification gate (Oxfmt tabs, type-aware Oxlint, typecheck, Vitest)
mise run check

# 5. Bundle the ESM + .d.ts TypeScript SDK via vp pack
mise run pack
```

> **Tab Indentation Rule**: The `fmt` block in `vite.config.ts` enforces `useTabs: true`. The `hk` `pre-commit` hook automatically formats staged TypeScript/TSX files with `vp fmt` and verifies them with `vp check`.

---

## 2. Local Development Modes

### Mode A: Interactive Local Actor Workbench UI

Launch the Fastify v5 + Vite+ Workbench on `http://localhost:3000`:

```bash
mise run workbench
# or
bun run dev
```

From the Workbench you can:

- Configure all Jobs.cz facets (keywords, locations, radius, salary floor, work mode, employment types, education, languages, CZ/EN language mutation, fallback toggle).
- Preview compiled Jobs.cz URLs and validated Input Schema JSON in real time.
- Execute deterministic **Fixture Mode** scrapes (zero external HTTP calls) or **Live Jobs.cz** scrapes.
- Inspect normalized dataset rows, export formula-safe CSV/JSON, and browse live-rendered Mermaid diagrams and operational docs.

### Mode B: Local Apify Actor CLI Execution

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
	"extractContacts": true,
	"maxConcurrency": 8,
	"requestDelayMs": 350,
	"enablePayPerEvent": true
}
```

Run the Actor locally:

```bash
bun run start:actor
# or via Apify CLI from the actor package
cd packages/jobs-cz-actor && apify run
```

Outputs are written to:

- `storage/datasets/default/*.json` — Normalized `NormalizedJobRecord` items.
- `storage/key_value_stores/default/RUN_SUMMARY.json` — Structured run telemetry, template hit rates, bilingual fallback stats, and PPE charge ledger.

---

## 3. Deploying to Apify Cloud

```bash
# Authenticate with your Apify personal API token (never commit tokens!)
apify login

# Push Actor source, Dockerfile, and .actor/* schemas to Apify Cloud
cd packages/jobs-cz-actor
apify push
```

The Apify platform automatically reads:

- `packages/jobs-cz-actor/.actor/actor.json` — Actor metadata, Node 26 `Dockerfile`, memory bounds (`minMemoryMbytes: 256`, `defaultMemoryMbytes: 512`, `maxMemoryMbytes: 1024`), and schema bindings.
- `packages/jobs-cz-actor/.actor/input_schema.json` — Generates the interactive Apify Console input form.
- `packages/jobs-cz-actor/.actor/output_schema.json` — Exposes direct Console links to dataset views and `RUN_SUMMARY`.
- `packages/jobs-cz-actor/.actor/dataset_schema.json` — Defines all 35 `NormalizedJobRecord` fields and the Jobs.cz Overview table view.
- `packages/jobs-cz-actor/.actor/key_value_store_schema.json` — Surfaces `RUN_SUMMARY` in a dedicated Key-Value Store collection.

---

## 4. Proxy & Friendly Rate-Limiting Configuration

Jobs.cz serves Czech regional audiences and enforces polite rate thresholds:

- **Recommended Proxy Group**: Apify Residential or Czech Datacenter proxies (`countryCode: "CZ"`) when scaling beyond 200 listings/run.
- **Friendly Defaults**: `maxConcurrency: 8` and `requestDelayMs: 350` (with randomized jitter) balance throughput and politeness while preventing HTTP 429 bursts.
- Never increase `maxConcurrency` above `10` without dedicated proxy pools.

---

## 5. Pay-Per-Event (PPE) Monetization Setup

In **Apify Console → Actor → Publication & Monetization → Pay per event**, register these exact event names matching `packages/jobs-cz-actor/src/scraper/guardrails.ts`:

| Event Name              | Trigger Condition                                                                               | Suggested Unit       |
| :---------------------- | :---------------------------------------------------------------------------------------------- | :------------------- |
| `job-listing-scraped`   | Charged once per validated, deduplicated `NormalizedJobRecord` pushed to the dataset            | Per 1 job record     |
| `external-ats-enriched` | Charged when an off-domain branded microsite or external ATS page yields enriched detail fields | Per 1 ATS enrichment |

The Actor automatically reads `ChargeResult.eventChargeLimitReached` from `Actor.charge()` and halts gracefully before exceeding a user's configured maximum spend. When running on Apify Cloud (`Actor.isAtHome()`), `enablePayPerEvent` is always enforced (`true`) regardless of raw input payload overrides, and is omitted from the public Console input form.

---

## 6. Scheduling Incremental Runs

To run a daily delta monitor without duplicate items:

1. Create an **Apify Schedule** (e.g., `0 7 * * *` Europe/Prague).
2. Set `publishedWithinDays: 2`, `sortBy: "date"`, `deduplicateAcrossRuns: true`, and `deduplicationStoreName: "jobs-cz-seen-ids"`.
3. Connect an Apify Webhook on `ACTOR.RUN.SUCCEEDED` to ingest newly pushed dataset items into your warehouse or ATS.
