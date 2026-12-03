# Operations Runbook — Czech Job-Board Apify Actors

This runbook covers routine monitoring, layout drift recovery, friendly rate-limit tuning, Práce za Rohem pagination and enrichment troubleshooting, and `verify:tla` failure diagnosis across `@espoem/jobs-cz-actor`, `@espoem/prace-za-rohem-actor`, `@espoem/scraper-core`, and `@espoem/jobs-cz-workbench`.

---

## 1. Key Health Signals (`RUN_SUMMARY` Telemetry)

Inspect `RUN_SUMMARY` in the run's default Key-Value Store after every scheduled batch:

| Metric                                   | Healthy Baseline        | Warning Threshold | Action                                                                                                 |
| :--------------------------------------- | :---------------------- | :---------------- | :----------------------------------------------------------------------------------------------------- |
| `jobsExtracted / jobsDiscovered`         | > 70% (non-incremental) | < 30%             | Check `warnings` for DOM/API drift or over-strict post-filters                                         |
| `templateBreakdown['json-ld']` (Jobs.cz) | 55% – 85%               | Drops to 0%       | Inspect Jobs.cz detail markup for JSON-LD schema changes                                               |
| `rateLimitEvents` (HTTP 429 / 503)       | 0 – 2 per 100 reqs      | > 5 per 100 reqs  | Reduce `maxConcurrency` to `1–2`, increase `requestDelayMs` to `1200+`, enable CZ proxies              |
| `securityBlockedUrls`                    | 0                       | > 0 unexpected    | Review blocked hosts/IPs in `warnings` (open redirect, unallowlisted host, or DNS-resolved private IP) |
| `ppeCharges.limitReached`                | `false`                 | `true`            | Expected when user sets a tight spend cap; verify partial dataset integrity                            |

---

## 2. Incident Playbooks

### Playbook A: Jobs.cz Selector or Markup Drift (Empty Titles / Zero Discovered Jobs)

**Symptoms**: `pagesCrawled > 0`, `jobsDiscovered === 0`, or extracted records missing `company`/`salary`.

1. Reproduce deterministically against saved HTML fixtures:
   ```bash
   bun run test
   ```
2. Fetch a fresh live search page and `/rpd/{id}/` detail page (both Czech `/prace/` and English `/en/jobs/` mutations) and compare selectors against `packages/jobs-cz-actor/src/scraper/extractors.ts`.
3. Update the tiered extractor (`extractSearchPage` or `extractJobDetail`) preserving Tier 1 (`JSON-LD`) precedence so future CSS renames remain resilient.
4. Add a new regression HTML fixture to `packages/jobs-cz-actor/src/scraper/fixtures.ts` and a unit assertion in `packages/jobs-cz-actor/src/scraper/scraper.test.ts`.
5. Run the **4-Member Review Tank** checklist from `AGENTS.md`, run `mise run check`, and re-push via `cd packages/jobs-cz-actor && apify push`.

### Playbook B: HTTP 429 / Rate Limiting / Bot Challenge

**Symptoms**: Elevated `rateLimitEvents`, repeated retries, or `CrawlExecutionError` timeouts.

1. Verify friendly rate limits are active (`maxConcurrency <= 3`, `requestDelayMs >= 600`).
2. Confirm `FriendlyRateLimiter` is honoring `Retry-After` headers (check logs for backoff scheduling).
3. Switch `proxyConfiguration` to Apify Proxy with `groups: ["RESIDENTIAL"]` and `countryCode: "CZ"`.
4. Lower `maxPagesPerSearch` (Jobs.cz) or narrow location/region filters (Práce za Rohem) and split broad queries into targeted scheduled tasks.

### Playbook C: Sparse Results on Single Language Mutation (Jobs.cz)

**Symptoms**: English-speaking IT roles in Prague return fewer hits when querying only `/prace/` or only `/en/jobs/`.

1. Set `languageMutation: "auto"` and `fallbackToAlternateLanguage: true`.
2. Verify `RUN_SUMMARY.languageBreakdown` shows both `cs` and `en` coverage and deduplication prevents double-counting shared `jobId`s across mutations.

### Playbook D: Cross-Run Deduplication Store Reset or Corruption

**Symptoms**: Scheduled incremental runs skip expected listings after a test backfill, or `deduplicationStoreName` grows very large.

1. Open Apify Console -> Storage -> Key-Value Stores -> select your `deduplicationStoreName` (`jobs-cz-seen-ids` or `prace-za-rohem-seen-jobs`).
2. Inspect the `SEEN_JOB_IDS` JSON record (stored as `{ updatedAt: string, ids: readonly string[] }`).
3. To re-scrape recent listings, prune entries older than 90 days or delete the `SEEN_JOB_IDS` key before triggering a clean run.
4. Note: Crawlee v4 no longer auto-empties named Request Queues between runs—always use unique or default ephemeral run queues unless intentionally resuming a crashed run.

### Playbook E: Outbound SSRF / DNS-Rebinding Block Alert

**Symptoms**: `securityBlockedUrls > 0` in `RUN_SUMMARY`.

1. Review the logged host and reason (`SecurityPolicyError`) in `RUN_SUMMARY.warnings`.
2. Confirm whether the target or redirect pointed to a non-HTTPS URL, an unallowlisted host, a private/RFC1918 IP, localhost, cloud metadata (`169.254.169.254`), or a DNS-rebound private IP rejected by `assertSafeResolvedAddress`.
3. **Never** weaken `assertSafeTargetUrl`, `assertSafeResolvedAddress`, or `assertSafeRedirectTarget` to bypass private IP or allowlist checks. If an external employer uses plain HTTP, keep it blocked and rely on the native listing summary.

### Playbook F: Práce za Rohem Pagination Offset Ceiling (`start <= 5000`)

**Symptoms**: A broad nationwide query reports more than `5,050` matching listings (`PZR_MAX_UNPARTITIONED_RESULTS`), or pagination stops at offset `start = 5000` (`PZR_MAX_OFFSET_CEILING`) with a ceiling warning in `RUN_SUMMARY` or the Workbench preview.

1. Enable **`partitionByRegion: true`** in Actor input so the orchestrator partitions the search across all 14 Czech administrative regions (`PZR_CZECH_REGIONS`) and resets `start = 0` per region while deduplicating shared advert IDs.
2. If a single region still exceeds 5,050 listings, combine `regions` with narrower filters (`publishedWithinDays`, `employmentTypes`, `salaryMin`, or `searchQueries`).
3. Never raise `PZR_MAX_OFFSET_CEILING` above `5000`—the upstream endpoint rejects offsets above 5,000.

### Playbook G: ARES & Atmoskop Enrichment Cache, Backoff & PPE Caps

**Symptoms**: Elevated latency or `429`/`503` warnings when `includeCompanyInfo: true` or `includeEmployerRating: true`, or enrichment fields returning `null` partway through a run.

1. **Per-Run Cache Behavior**: `makeAresEnricher` caches by normalized company name (`normalizeCompanyCacheKey`) and `makeAtmoskopEnricher` caches by canonical Atmoskop URL and normalized company name. Cached hits skip both network fetches and PPE charges (`charged: false`).
2. **Backoff & Pacing**: External enrichers enforce `PZR_ENRICHMENT_MIN_DELAY_MS` (`500ms`) through `FriendlyRateLimiter` and honor `Retry-After` on HTTP `429` and `503` (up to `maxRetries = 2`). If ARES or Atmoskop throttles, lower `maxConcurrency` to `2–3` and increase `requestDelayMs` to `800+`.
3. **Allowlist & Spend Caps**: Atmoskop URLs are checked against `ATMOSKOP_SECURITY_POLICY` before reserving a `employer-rating` charge so invalid hosts never bill. If `ChargeMeter` hits `eventChargeLimitReached` on `company-info` or `employer-rating`, enrichment halts cleanly without failing already-extracted core listings.

### Playbook H: `verify:tla` Formal Verification Failures

**Symptoms**: `bun run verify:tla` or the `hk` `pre-push` hook exits non-zero with a TLC invariant violation or deadlock counterexample.

1. Run the failing package's spec directly to inspect the full TLC counterexample trace:
   ```bash
   bun --filter @espoem/scraper-core verify:tla
   bun --filter @espoem/jobs-cz-actor verify:tla
   bun --filter @espoem/prace-za-rohem-actor verify:tla
   bun --filter @espoem/jobs-cz-workbench verify:tla
   ```
2. Trace the failing action back to the production guard function in the corresponding `invariants.ts` module (`canAdvanceOffset`, `canEmitRecruiterPii`, `canReserveEnrichment`, `canCommitChargedRecord`, etc.).
3. Fix the production guard logic first, then re-run `bun run verify:tla` and `bun run test` so the runtime code and TLA+ model remain 1:1 aligned. Never silence or weaken an invariant to make TLC pass.

---

## 3. Release Verification Checklist

Before tagging a production Apify build:

- [ ] `mise run check` passes (`vp check`, Vitest suites across all 4 packages, and `bun run verify:tla` with 0 errors and 0 deadlocks).
- [ ] `bun run pack:sdk` emits clean ESM + `.d.ts` artifacts under both `packages/jobs-cz-actor/dist-sdk/` and `packages/prace-za-rohem-actor/dist-sdk/`.
- [ ] `bun run build` builds the multi-actor Workbench cleanly.
- [ ] Fixture mode runs succeed for both actors (all 4 Jobs.cz templates across `cs`/`en`, plus Práce za Rohem search/detail/ARES/Atmoskop with `extractContacts: false` PII redaction verified).
- [ ] `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/APIFY_SETUP.md`, `docs/RUNBOOK.md`, `GLOSSARY.md`, and `.actor/*.json` match the latest code.
- [ ] ADR-0001 human legal sign-off recorded before any public Apify Store publication of `prace-za-rohem-scraper`.
- [ ] 4-Member Model Review Tank sign-off recorded on the change.
