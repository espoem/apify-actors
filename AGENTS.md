# AGENTS.md — Engineering Constitution & Agent Governance

This repository implements the **Jobs.cz Apify Actor & Deep-Module TypeScript SDK** using **TypeScript**, **Effect v4**, **Apify SDK v4**, **Crawlee v4**, **SolidJS 2.x**, **Solid Primitives**, **TanStack** (`@tanstack/solid-query`, `@tanstack/table-core`), **Fastify v5**, **Vite+** (`vp` — unified build, type-aware Oxlint, hard-tab Oxfmt, Vitest with coverage, and `vp pack`), **mise**, and **hk**.

All code, comments, schemas, commit messages, tests, and documentation **must be written in English**.

---

## 1. Core Architectural Principles

### Deep Modules & Narrow Public API

Follow John Ousterhout's deep-module principle:

- Every module in `packages/jobs-cz-actor/src/scraper/` must expose a **small, stable, strongly typed public API** while hiding URL encoding quirks, bilingual parsing, DOM template diversity, SSRF checks, friendly rate limiting, and retry complexity inside the module.
- External consumers (the Apify Actor entrypoint, library callers, and the Fastify v5 Workbench bridge) must import only from `packages/jobs-cz-actor/src/scraper/index.ts` (or `@espoem/jobs-cz-actor`).
- Never leak Cheerio instances, raw HTTP response objects, or Apify SDK globals across module boundaries.

### Effect v4 Discipline

- Model domain failures explicitly using `Data.TaggedError` in `packages/jobs-cz-actor/src/scraper/errors.ts`. Never throw untyped strings or swallow errors silently.
- Validate untrusted external boundaries (Actor inputs, API request payloads) with `Schema` from `effect`.
- Define stateful/side-effecting infrastructure (`FriendlyRateLimiter`, `DeduplicationStore`, `ChargeMeter`) as Effect `Context.Service` + `Layer` implementations so unit tests run deterministically without network or Apify Cloud tokens.
- Keep `packages/jobs-cz-actor/src/scraper/index.ts` ergonomic by offering both Effect-native (`*Effect`) and Promise-returning convenience wrappers.

### Bilingual Jobs.cz Coverage (CZ & EN Mutations)

- Jobs.cz publishes listings across both Czech (`/prace/...`) and English (`/en/jobs/...`) mutations.
- All URL builders, search parsers, salary/date normalizers, and detail extractors must handle both `cs` and `en` mutations cleanly and support automatic alternate-language fallback when it improves result completeness.

### Zero Implicit State (SolidJS 2.x UI & Runtime)

- **Never** rely on hidden module-level mutable singletons or conflicting boolean flags (`isLoading && isError && hasData`).
- All Workbench UI state must flow through the explicit discriminated-union state machine and pure reducer in `apps/workbench/src/workbench/state.ts`, mounted via **SolidJS 2.x** (`solid-js@2.x`, `@solidjs/web@2.x`), **Solid Primitives** (`@solid-primitives/storage`, `@solid-primitives/scheduled`, `@solid-primitives/keyboard`), and **TanStack** (`@tanstack/solid-query`, `@tanstack/table-core`).
- Every transition in `apps/workbench/src/workbench/state.ts` must be covered by deterministic unit tests.

---

## 2. Mandatory Multi-Model Review & Decision Governance

### Review Tank (4 Model Members)

Every non-trivial review task (pull request, module refactor, selector update, security hardening, or release candidate) **must** be reviewed by a **Tank of 4 independent model/specialist perspectives**:

1. **Architecture & Deep-Module Reviewer**: Audits public API surface area, Effect v4 typed error channels, coupling, and zero implicit state.
2. **Security & Hardening Reviewer (STRIDE / OWASP)**: Audits SSRF protections, URL/IP blocklists, ReDoS safety, CSV/HTML sanitization, rate-limit resilience, and secret handling.
3. **Domain & Scraping Fidelity Reviewer**: Audits Czech + English Jobs.cz URL facets, JSON-LD / DOM / branded microsite / external ATS extraction edge cases, and compensation/date normalization accuracy.
4. **Operations, DX & Accessibility Reviewer**: Audits Apify v4 / Crawlee v4 lifecycle behavior, PPE charging limits, `mise`/`hk` gates, WCAG AA contrast, keyboard navigation, and documentation parity.

A review passes only when all 4 members report zero unresolved High-severity findings.

### Decision Challenge Group (3 Model Members)

Every architectural, public API, or UI design decision **must** be challenged by a **Group of 3 adversarial perspectives** before locking it in:

1. **Advocate / Proposer**: Presents the chosen design, explicit trade-offs, and expected maintenance cost.
2. **Skeptic / Red-Teamer**: Stress-tests failure modes (Jobs.cz layout shifts, 429 bans, malformed Unicode, adversarial redirects, cognitive overhead of the public API).
3. **Pragmatic Simplifier**: Challenges unnecessary abstractions, proposes deeper/narrower module boundaries, and verifies alignment with `AGENTS.md` and `docs/ARCHITECTURE.md`.

---

## 3. Tooling, Formatting & Git Hooks (`mise` + `hk` + `Vite+`)

All local runtime binaries are pinned via **`mise`** (`mise.toml`), Git hooks are managed via **`hk`** (`hk.pkl`), and build/lint/format/test/pack configuration is unified inside **`vite.config.ts`** via **`vite-plus` (`vp`)**.

| Tool       | Purpose                                                           | Configuration             |
| :--------- | :---------------------------------------------------------------- | :------------------------ |
| `mise`     | Pins Node 26, `bun`, `hk`, and `apify-cli`                        | `mise.toml`               |
| `hk`       | Fast parallel `pre-commit` and `pre-push` Git hooks invoking `vp` | `hk.pkl`                  |
| `vp fmt`   | Oxfmt formatting with **hard tabs** (`useTabs: true`)             | `vite.config.ts` (`fmt`)  |
| `vp check` | Unified formatting, **type-aware Oxlint**, and type checking      | `vite.config.ts` (`lint`) |
| `vp test`  | Vitest unit tests with V8 coverage reporting                      | `vite.config.ts` (`test`) |
| `vp pack`  | ESM + `.d.ts` SDK library bundling via `tsdown`                   | `vite.config.ts` (`pack`) |

### Required Quality Gate Commands

Before declaring any change complete:

```bash
bun run fmt:check
bun run lint
bun run typecheck
bun run test
bun run pack:sdk
bun run build
```

---

## 4. Security & Friendly Scraping Guardrails

- **Friendly Rate Limiting**: Never bypass `FriendlyRateLimiter`. Default concurrency is `8`, minimum per-host spacing is `350ms` with randomized jitter, and `Retry-After` headers must always be honored.
- **STRIDE & OWASP Top 10**: Follow `docs/SECURITY.md`. Never disable `assertSafeTargetUrl` on external ATS fetches, never bind scraped markup via `innerHTML`, and never skip `neutralizeCsvFormula` when exporting tabular data.

---

## 5. Living Documentation Sync Checklist

Whenever you modify a public module signature, input/dataset schema, crawler state transition, or security control, update the corresponding document in the **same commit**:

- [ ] `docs/ARCHITECTURE.md` — Update deep-module contract table and Mermaid diagrams.
- [ ] `docs/APIFY_SETUP.md` — Update Apify CLI, Proxy, PPE events, or `mise`/`hk` steps.
- [ ] `docs/RUNBOOK.md` — Update troubleshooting playbooks, alerts, or recovery steps.
- [ ] `docs/SECURITY.md` — Update STRIDE threats and OWASP Top 10 control mappings.
- [ ] `packages/jobs-cz-actor/.actor/input_schema.json` & `packages/jobs-cz-actor/.actor/dataset_schema.json` — Keep 1:1 parity with `packages/jobs-cz-actor/src/scraper/contracts.ts`.

---

## Agent skills

### Issue tracker

GitHub Issues (`espoem/apify-actors` via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Verify commands

- Formatter: `bun run fmt:check`
- Linter: `bun run lint`
- Type check: `bun run typecheck`
- Test: `bun run test`
