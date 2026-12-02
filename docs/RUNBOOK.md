# Operations Runbook — Jobs.cz Apify Actor

This runbook covers routine monitoring, failure diagnosis, Jobs.cz layout drift recovery, friendly rate-limit tuning, and incident response for production runs.

---

## 1. Key Health Signals (`RUN_SUMMARY` Telemetry)

Inspect `RUN_SUMMARY` in the run's default Key-Value Store after every scheduled batch:

| Metric                           | Healthy Baseline        | Warning Threshold | Action                                                                                    |
| :------------------------------- | :---------------------- | :---------------- | :---------------------------------------------------------------------------------------- |
| `jobsExtracted / jobsDiscovered` | > 70% (non-incremental) | < 30%             | Check `warnings` for DOM drift or over-strict post-filters                                |
| `templateBreakdown['json-ld']`   | 55% – 85%               | Drops to 0%       | Inspect Jobs.cz detail markup for JSON-LD schema changes                                  |
| `rateLimitEvents` (HTTP 429)     | 0 – 2 per 100 reqs      | > 5 per 100 reqs  | Reduce `maxConcurrency` to `1–2`, increase `requestDelayMs` to `1200+`, enable CZ proxies |
| `securityBlockedUrls`            | 0                       | > 0 unexpected    | Review blocked redirect hosts in `warnings` (possible open redirect or private IP target) |
| `ppeCharges.limitReached`        | `false`                 | `true`            | Expected when user sets a tight spend cap; verify partial dataset integrity               |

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

1. Immediately verify friendly rate limits are active (`maxConcurrency <= 3`, `requestDelayMs >= 600`).
2. Confirm `FriendlyRateLimiter` is honoring `Retry-After` headers (check logs for `Backoff scheduled`).
3. Switch `proxyConfiguration` to Apify Proxy with `groups: ["RESIDENTIAL"]` and `countryCode: "CZ"`.
4. Lower `maxPagesPerSearch` and split broad queries into targeted location/category tasks.

### Playbook C: Sparse Results on Single Language Mutation

**Symptoms**: English-speaking IT roles in Prague return fewer hits when querying only `/prace/` or only `/en/jobs/`.

1. Set `languageMutation: "auto"` and `fallbackToAlternateLanguage: true`.
2. Verify `RUN_SUMMARY.languageBreakdown` shows both `cs` and `en` coverage and deduplication prevents double-counting shared `jobId`s across mutations.

### Playbook D: Cross-Run Deduplication Store Reset or Corruption

**Symptoms**: Scheduled incremental runs skip expected listings after a test backfill, or `deduplicationStoreName` grows very large.

1. Open Apify Console → Storage → Key-Value Stores → select your `deduplicationStoreName` (default `jobs-cz-seen-ids`).
2. Inspect the `SEEN_JOB_IDS` JSON record (stored as `{ updatedAt, ids: Record<string, string> }`).
3. To re-scrape recent listings, prune entries older than 90 days or delete the `SEEN_JOB_IDS` key before triggering a clean run.
4. Note: Crawlee v4 no longer auto-empties named Request Queues between runs—always use unique or default ephemeral run queues unless intentionally resuming a crashed run.

### Playbook E: External ATS SSRF Block Alert

**Symptoms**: `securityBlockedUrls > 0` in `RUN_SUMMARY`.

1. Review the logged host and reason (`SecurityPolicyError`) in `RUN_SUMMARY.warnings`.
2. Confirm whether the external employer link redirected to a non-HTTPS URL, private/RFC1918 IP, localhost, or cloud metadata endpoint (`169.254.169.254`).
3. **Never** weaken `assertSafeTargetUrl` to bypass private IP or protocol blocks. If an employer uses plain HTTP, keep it blocked and rely on the native Jobs.cz listing summary.

---

## 3. Release Verification Checklist

Before tagging a production Apify build:

- [ ] `mise run check` passes (`vp check` formatting/type-aware lint/typecheck and all Vitest suites with coverage).
- [ ] `bun run pack:sdk` emits clean ESM + `.d.ts` SDK artifacts under `packages/jobs-cz-actor/dist-sdk/`.
- [ ] Fixture mode run produces expected records across all 4 templates (`json-ld`, `jobs-standard`, `branded-microsite`, `external-ats`) and both `cs`/`en` mutations.
- [ ] `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and `packages/jobs-cz-actor/.actor/*.json` match the latest code.
- [ ] 4-Member Model Review Tank sign-off recorded on the change.
