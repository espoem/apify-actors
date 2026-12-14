# Apify Store Readiness & Monetization Checklist

Operational pre-publish checklist for all publishable Apify Actors and companion TypeScript SDK packages in `espoem/apify-actors`.

## 1. Required `.actor/` Artifacts & Schema Validation

Every publishable actor under `packages/*-actor/.actor/` must ship all five artifacts and pass `apify validate-schema`:

- `actor.json` (`actorSpecification: 1`, semver `version`, `minMemoryMbytes`/`defaultMemoryMbytes`/`maxMemoryMbytes`, `dockerfile`, `input`, `output`, `storages.dataset`, `storages.keyValueStore`).
- `input_schema.json` (clear titles/descriptions, sensible `prefill` defaults, trial-safe `maxRecords`/`maxItems` default `<= 25`, `isSecret: true` with no `minLength`/`maxLength`/`pattern` per `@apify/json_schemas`).
- `output_schema.json` (links to default dataset and `RUN_SUMMARY` key-value record).
- `dataset_schema.json` (typed table views with human-readable column labels and formats).
- `key_value_store_schema.json` (documents `RUN_SUMMARY` telemetry and charge ledger).

Validation gate (enforced in `.github/workflows/ci.yml`):

```sh
for schema in packages/*/.actor/input_schema.json; do
  apify validate-schema "$schema"
done
```

## 2. Pay-Per-Event (PPE) Monetization & Unit Economics

All actors use **Pay-Per-Event (PPE)** rather than Pay-Per-Result (deprecated for new Store actors) or monthly rental. On Apify Cloud (`Actor.isAtHome()`), PPE charging is always enabled and halts gracefully when `Actor.charge()` reports `eventChargeLimitReached: true`.

| Actor Slug                   | PPE Events                                                      | Suggested Unit Price                                                    | Proxy Profile                                    | Estimated Cost / 1k Records                   |
| :--------------------------- | :-------------------------------------------------------------- | :---------------------------------------------------------------------- | :----------------------------------------------- | :-------------------------------------------- |
| `jobs-cz-scraper`            | `job-listing-scraped`, `external-ats-enriched`                  | `$2.00 / 1k` listings (`$0.002`), `$1.00 / 1k` ATS enrichments          | CZ Datacenter (`>200` listings) or Residential   | `~$0.10` (datacenter)                         |
| `prace-za-rohem-scraper`     | `actor-start`, `job-listing`, `company-info`, `employer-rating` | `$0.005` start, `$2.00 / 1k` listings, `$1.00–$1.50 / 1k` ARES/Atmoskop | CZ Datacenter or Residential                     | `~$0.10` (datacenter)                         |
| `nrpzs-providers-scraper`    | `actor-start`, `provider-record`                                | `$0.005` start, `$3.00 / 1k` records (`$0.003`)                         | CZ Residential (`groups-RESIDENTIAL,country-CZ`) | `~$0.40–$0.90` (50–100 MB proxy + `~0.14` CU) |
| `ema-epar-medicines-scraper` | `actor-start`, `medicine-record`                                | `$0.005` start, `$3.00 / 1k` records (`$0.003`)                         | CZ Residential or EU Residential                 | `~$0.40–$0.90` (proxy-dominated)              |

Economics notes (verify exact rates on the Apify account before publishing):

- Apify retains ~20% platform fee (~80% developer share); at `$3.00 / 1k` on NRPZS/EMA, net margin is `~$1.50–$2.00 / 1k` (`~65–80%`).
- Always ship a free-tier friendly default (`maxRecords <= 25`) so prospective buyers can test runs within Apify's free credit allowance.
- Register every event name verbatim in **Apify Console -> Actor -> Publication & Monetization -> Pay per event**.

## 3. README, SEO & Legal / GDPR Requirements

- Clear SEO title, one-paragraph value proposition, and concrete target-buyer use cases.
- Copy-pasteable sample Input JSON and sample Output JSON record matching `dataset_schema.json`.
- Explicit robots.txt, rate-limit, and data-licence attribution:
  - **NRPZS (`nrpzs.uzis.cz`)**: Public Czech registry (CC BY 4.0); includes natural-person healthcare providers' names and business addresses — include a GDPR lawful-basis notice in the actor README and keep optional contact extraction opt-in (`extractContacts: false` by default).
  - **EMA EPAR (`www.ema.europa.eu`)**: Include the mandatory EMA legal notice acknowledgement (`European Medicines Agency`, `https://www.ema.europa.eu/en/about-us/legal-notice`) on every emitted record.
  - **Jobs.cz & Práce za Rohem**: Keep `extractContacts: false` by default so recruiter PII is never emitted without explicit caller opt-in.
- Support contact / issue tracker link and changelog version matching `actor.json`.

## 4. Dual-Distribution Safety (Apify Store + Free Internal npm SDK)

- **Zero Apify imports in SDK bundles:** Verified by `bun run verify:sdk` (`scripts/verify-sdk-bundles.ts`). Pure `*-scraper` library packages must additionally have **zero `crawlee` / `@crawlee/*` imports**.
- **SSRF enforcement before transport:** Every scraper enforces a strict host allowlist, private/link-local/metadata IP block, redirect revalidation, and response size cap inside `@espoem/scraper-core` _before_ any injected `Transport` executes.
- **Zero secrets in libraries or fixtures:** `APIFY_TOKEN`, proxy credentials, and downstream ingest tokens live exclusively in thin actor wrappers or host environment variables — never in library code, fixtures, or logs.
- **Deterministic CI & Provenance:** CI runs offline golden fixture tests with `NoopChargeMeter`. Tagged releases publish `@espoem/*-scraper` packages to GitHub Packages with SBOM and `actions/attest-build-provenance`.
