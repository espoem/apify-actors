# Security Architecture — STRIDE Threat Model & OWASP Top 10 Hardening

This document catalogs trust boundaries, SSRF/DNS protections, ToS and GDPR compliance gates, STRIDE threat mitigations, OWASP Top 10 controls, and dependency hygiene across `@espoem/scraper-core`, `@espoem/jobs-cz-actor`, `@espoem/prace-za-rohem-actor`, and `@espoem/jobs-cz-workbench`.

---

## 1. Trust Boundaries

```mermaid
flowchart TB
	UntrustedInput["Untrusted Actor Input / Workbench Form"] -->|Effect v4 Schema Validation| Boundary1["Input Boundary"]
	Boundary1 --> Orchestrator["Actor Orchestrators & Enrichers"]
	Orchestrator -->|"assertSafeTargetUrl + assertSafeResolvedAddress\nManual Redirect Check + FriendlyRateLimiter"| Boundary2["Outbound Network Boundary"]
	Boundary2 --> ExternalSites[("Jobs.cz · Prace za Rohem · ARES · Atmoskop · External ATS")]
	ExternalSites -->|"2 MB Response Cap · Cheerio Text Extraction · PII Redaction"| Boundary3["Untrusted Payload Boundary"]
	Boundary3 --> Dataset["Normalized Dataset & Formula-Safe CSV/JSON Export"]
```

---

## 2. Outbound Network, SSRF & Payload Hardening (`@espoem/scraper-core`)

All outbound HTTP requests across both actors and external enrichers pass through shared controls in `packages/scraper-core/src/security.ts`:

- **DNS-Rebinding Protection (`assertSafeResolvedAddress`)**: Resolves every target hostname before fetch via `node:dns/promises` (`lookup(hostname, { all: true, verbatim: true })`) and rejects any response containing loopback (`127.0.0.0/8`, `::1`), RFC1918 private ranges, link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), CGNAT (`100.64.0.0/10`), or IPv4-mapped IPv6 private addresses.
- **Strict Per-Target HTTPS Host Allowlists**: Only `https:` URLs are permitted, and each outbound client enforces a dedicated host allowlist (`allowExternalHosts: false` except opt-in Jobs.cz `followExternalAts`):
  - Jobs.cz primary & Capybara microsites: `jobs.cz`, `www.jobs.cz`, `*.jobs.cz`
  - Práce za Rohem API (`PZR_HOST_ALLOWLIST`): `www.pracezarohem.cz`
  - ARES registry enricher (`ARES_HOST_ALLOWLIST`): `ares.gov.cz`
  - Atmoskop employer rating enricher (`ATMOSKOP_HOST_ALLOWLIST`): `www.atmoskop.cz`, `atmoskop.cz`
- **Unallowlisted Redirect Rejection**: Outbound fetches run with `redirect: 'manual'`. Every `3xx` `Location` header is validated through `assertSafeRedirectTarget` against the active target allowlist and bounded by `PZR_MAX_REDIRECT_HOPS` (`3` hops). Any redirect to an unallowlisted host, non-HTTPS scheme, or private IP aborts immediately with `SecurityPolicyError`.
- **2 MB Response Size Cap**: `readResponseTextWithLimit` and `readResponseTextWithLimitEffect` enforce `DEFAULT_MAX_RESPONSE_BYTES` (`2 * 1024 * 1024` bytes) while streaming response chunks, aborting oversized payloads before JSON or HTML parsing.

---

## 3. Legal, ToS & GDPR Compliance Gates

- **Alma Career ToS Compliance Gate (ADR-0001)**: As documented in [ADR-0001](adr/0001-prace-za-rohem-tos-compliance-gate.md), Alma Career's B2C Terms of Use and B2B GTC prohibit automated bulk extraction of `pracezarohem.cz`. `@espoem/prace-za-rohem-actor` is built and verified with recorded fixtures, strict `FriendlyRateLimiter` discipline, and zero auth/CAPTCHA/WAF bypasses. Public Apify Store publication remains gated behind explicit human legal sign-off or written Alma Career consent (`letstalk@almacareer.com`).
- **GDPR Recruiter PII Opt-In (`extractContacts`)**: Recruiter personal data (`recruiter.name`, `recruiter.email`, `recruiter.phone`, `recruiter.initials`, plus inline contact details in descriptions) is redacted by default (`extractContacts: false`). Callers who explicitly enable `extractContacts: true` assume responsibility for establishing a valid GDPR legal basis (such as legitimate interest or consent) and complying with data-subject rights before storing or sharing personal contact records.
- **Zero-PII TLA+ Safety Invariant**: `packages/prace-za-rohem-actor/src/scraper/specs/praceZaRohemPipeline.tla.ts` formally model-checks the production guard `canEmitRecruiterPii(extractContacts)` from `invariants.ts`, proving that zero recruiter PII fields can reach output records when `extractContacts` is `false`.

---

## 4. Dependency Hygiene Policy (US20)

New or upgraded runtime and toolchain dependencies must satisfy the repository's supply-chain maturity gate before adoption:

- **Package Age**: Published package must be at least **1 year old** on npm/registry to avoid unvetted or typosquatted packages.
- **Maintenance Recency**: Upstream repository or registry releases must show active maintenance within the **last 2 months**.
- **Reproducible Pinning**: Runtime versions (`node`, `bun`, `hk`, `apify-cli`) are pinned in `mise.toml`, workspace dependencies are locked in `bun.lock`, and package manifests avoid unreviewed transitive tooling.

---

## 5. STRIDE Threat Model

| Category                       | Threat Scenario                                                                                                     | Impact   | Implemented Control                                                                                                                                                                                                                                                                               | Code Location                                                                                                                                                        |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S — Spoofing**               | Malicious `startUrls` or redirect impersonating internal services, Apify metadata endpoints, or unallowlisted hosts | High     | HTTPS-only scheme check; strict per-target host allowlists (`jobs.cz`, `www.pracezarohem.cz`, `ares.gov.cz`, `www.atmoskop.cz`); `redirect: 'manual'` + `assertSafeRedirectTarget`                                                                                                                | `packages/scraper-core/src/security.ts`, `packages/prace-za-rohem-actor/src/scraper/apiClient.ts`, `packages/prace-za-rohem-actor/src/scraper/enrichers.ts`          |
| **T — Tampering**              | Scraped job description injects HTML/JS or spreadsheet formula payloads (`=CMD(...)`)                               | High     | Zero raw HTML rendering in SolidJS (no `innerHTML` binding on scraped markup); Mermaid rendered with `securityLevel: 'strict'`; CSV formula neutralization (`neutralizeCsvFormula`)                                                                                                               | `packages/scraper-core/src/security.ts`, `apps/workbench/src/`                                                                                                       |
| **R — Repudiation**            | Unexplained scraping spikes, skipped records, or PPE billing bypass                                                 | Medium   | Immutable `RUN_SUMMARY` telemetry (`runId`, timestamps, rate-limit events, blocked URLs, deduplication counts, itemized PPE charge ledger); `enablePayPerEvent` forced `true` on Apify Cloud (`Actor.isAtHome()`), omitted from Jobs.cz `input_schema.json` and exposed locally on Práce za Rohem | `packages/scraper-core/src/guardrails.ts`, `packages/jobs-cz-actor/src/scraper/apifyAdapter.ts`, `packages/prace-za-rohem-actor/src/scraper/apifyAdapter.ts`         |
| **I — Information Disclosure** | Stack traces, Apify tokens, local paths, or unconsented recruiter PII leaked in outputs or API errors               | High     | Static doc-slug allowlist in Fastify; sanitized JSON error responses without stack traces; secrets strictly in `process.env`; default recruiter PII redaction (`extractContacts: false`) verified by `tla-ts`                                                                                     | `apps/workbench/server.ts`, `packages/prace-za-rohem-actor/src/scraper/normalizer.ts`, `packages/prace-za-rohem-actor/src/scraper/specs/praceZaRohemPipeline.tla.ts` |
| **D — Denial of Service**      | Oversized HTTP bodies, ReDoS on adversarial markup, unbounded pagination, or abusive API floods                     | High     | 2 MB streaming response cap (`DEFAULT_MAX_RESPONSE_BYTES`); bounded slicing and linear-time regexes; strict `maxItems`, `maxPagesPerSearch`, `start <= 5000`, and Fastify `100kb` `bodyLimit`; per-host `FriendlyRateLimiter` + Fastify sliding-window limiter                                    | `packages/scraper-core/src/security.ts`, `packages/scraper-core/src/rateLimiter.ts`, `apps/workbench/server.ts`                                                      |
| **E — Elevation of Privilege** | SSRF or DNS rebinding to cloud metadata (`169.254.169.254`), loopback (`127.0.0.1`, `::1`), or RFC1918 networks     | Critical | Multi-layer SSRF guard blocking private IPv4/IPv6, link-local, CGNAT, `.local`/`.internal` suffixes, and `node:dns/promises` DNS-resolved private IPs (`assertSafeResolvedAddress`) prior to every fetch                                                                                          | `packages/scraper-core/src/security.ts`                                                                                                                              |

---

## 6. OWASP Top 10 Control Matrix

| OWASP Category                                    | Applicability & Concrete Defense                                                                                                                                                                                                                 |
| :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A01: Broken Access Control**                    | Documentation API uses a strict static slug allowlist (`architecture`, `runbook`, `setup`, `security`, `agents`); Actor storage keys and `ActorRegistry` IDs (`jobs-cz`, `prace-za-rohem`) are strictly enumerated.                              |
| **A02: Cryptographic Failures**                   | HTTPS-only outbound target policy (`https:` required; `http:`, `file:`, `javascript:`, `data:` rejected); zero plaintext secrets in repository or client bundles.                                                                                |
| **A03: Injection**                                | Fastify v5 JSON route schemas + Effect v4 `Schema` strict input decoding; zero shell execution from user input; zero `eval`/`new Function` (enforced by Vite+ type-aware Oxlint); safe SolidJS text bindings; CSV formula prefix neutralization. |
| **A04: Insecure Design**                          | Friendly rate limiting baked into `@espoem/scraper-core` (`FriendlyRateLimiter`) with jitter and `Retry-After` compliance; explicit finite-state UI and 5 production-wired `tla-ts` specs eliminate inconsistent state transitions.              |
| **A05: Security Misconfiguration**                | Security HTTP headers via Fastify `onSend` hook (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`); strict Vite+ type-aware Oxlint security rules.                                                        |
| **A06: Vulnerable & Outdated Components**         | US20 dependency hygiene policy (>= 1 year old, active <= 2 months) with pinned versions (`apify` v4, `crawlee` v4, `effect` v4, `fastify` v5, `vite-plus`, `solid-js` 2.x, `cheerio` 1.2) managed via `mise.toml`.                               |
| **A07: Identification & Authentication Failures** | Apify API tokens are never accepted in client UI or query parameters; Actors inherit platform runtime credentials via `APIFY_TOKEN` environment variables on server/cloud only.                                                                  |
| **A08: Software & Data Integrity Failures**       | `hk.pkl` `pre-commit` (`vp-fmt`, `vp-check`) and `pre-push` (`vp-check`, `vp-test`, `verify-tla`) hooks enforce formatting, type safety, unit tests, and formal invariants before code enters remote branches.                                   |
| **A09: Security Logging & Monitoring Failures**   | Structured `RUN_SUMMARY` tracks `securityBlockedUrls`, `rateLimitEvents`, and `errors` cleanly without leaking credentials or redacted recruiter PII into traces.                                                                                |
| **A10: Server-Side Request Forgery (SSRF)**       | Dedicated `assertSafeTargetUrl`, `assertSafeResolvedAddress` (`node:dns/promises`), and `assertSafeRedirectTarget` guards enforce scheme, per-target allowlist, hop cap, and IP-range blocklists before every crawl or enrichment request.       |
