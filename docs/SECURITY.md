# Security Architecture — STRIDE Threat Model & OWASP Top 10 Hardening

This document catalogs the security boundaries, STRIDE threat analysis, and OWASP Top 10 mitigations implemented across the **Jobs.cz Apify Actor**, **Effect v4 Deep Modules**, and **Local Actor Workbench Fastify v5 API**.

---

## 1. Trust Boundaries

```mermaid
flowchart TB
	UntrustedInput[Untrusted Actor Input / Workbench Form] -->|Effect Schema Validation| Boundary1[Input Boundary]
	Boundary1 --> Orchestrator[Crawl Orchestrator]
	Orchestrator -->|SSRF Guard + Friendly Rate Limiter| Boundary2[Outbound Network Boundary]
	Boundary2 --> ExternalSites[(Jobs.cz & External ATS HTML)]
	ExternalSites -->|Cheerio Text Extraction + ReDoS-Safe Regex| Boundary3[Untrusted Markup Boundary]
	Boundary3 --> Dataset[Normalized Dataset & Safe CSV/JSON Export]
```

---

## 2. STRIDE Threat Model

| Category                       | Threat Scenario                                                                                                           | Impact   | Implemented Control                                                                                                                                                                                                                                                          | Code Location                                                                                                                                                  |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S — Spoofing**               | Malicious `startUrls` or external ATS redirect impersonating internal services or Apify metadata endpoints                | High     | Strict HTTPS-only scheme validation; primary crawl host allowlist (`jobs.cz`, `www.jobs.cz`); external ATS public-host & non-private IP enforcement                                                                                                                          | `packages/jobs-cz-actor/src/scraper/security.ts`                                                                                                               |
| **T — Tampering**              | Employer job description injects malicious HTML/JS or spreadsheet formula payloads (`=CMD(...)`)                          | High     | Zero raw HTML rendering in SolidJS (no `innerHTML` binding on scraped markup); Mermaid rendered with `securityLevel: 'strict'`; CSV formula-injection neutralization (`neutralizeCsvFormula`)                                                                                | `packages/jobs-cz-actor/src/scraper/security.ts`, `vite.config.ts`, `apps/workbench/src/workbench/`                                                            |
| **R — Repudiation**            | Unexplained scraping spikes, skipped records, or PPE billing bypass/disputes                                              | Medium   | Immutable `RUN_SUMMARY` telemetry recording `runId`, timestamps, rate-limit events, blocked URLs, deduplication counts, and itemized PPE charge ledger; `enablePayPerEvent` is forced `true` on Apify Cloud (`Actor.isAtHome()`) and omitted from public `input_schema.json` | `packages/jobs-cz-actor/src/scraper/guardrails.ts`, `packages/jobs-cz-actor/src/scraper/apifyAdapter.ts`, `packages/jobs-cz-actor/src/scraper/orchestrator.ts` |
| **I — Information Disclosure** | Stack traces, Apify tokens, or local filesystem paths leaked via Fastify API errors or `/api/docs/:slug` path traversal   | High     | Static allowlist map + Fastify enum schema for documentation slugs (zero user-derived path concatenation); sanitized JSON error responses without stack traces; secrets strictly in `process.env`                                                                            | `apps/workbench/server.ts`, `.env.example`                                                                                                                     |
| **D — Denial of Service**      | Catastrophic regex backtracking (ReDoS) on adversarial HTML, unbounded pagination/payloads, or abusive API request floods | High     | Bounded text slicing + linear-time regexes for contact/salary extraction; strict `maxItems`, `maxPagesPerSearch`, and Fastify `100kb` `bodyLimit`; friendly per-host rate limiter + Fastify sliding-window `preHandler` limiter                                              | `packages/jobs-cz-actor/src/scraper/normalizers.ts`, `packages/jobs-cz-actor/src/scraper/rateLimiter.ts`, `apps/workbench/server.ts`                           |
| **E — Elevation of Privilege** | SSRF to cloud metadata (`169.254.169.254`), loopback (`127.0.0.1`, `::1`), or RFC1918 networks via `followExternalAts`    | Critical | Multi-layer SSRF guard blocking loopback, private IPv4/IPv6, link-local, CGNAT, `.local`/`.internal` hostnames, and DNS-resolved private IPs prior to fetch                                                                                                                  | `packages/jobs-cz-actor/src/scraper/security.ts`                                                                                                               |

---

## 3. OWASP Top 10 Control Matrix

| OWASP Category                                    | Applicability & Concrete Defense                                                                                                                                                                                                                |
| :------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A01: Broken Access Control**                    | Documentation API uses a strict static slug allowlist (`architecture`, `runbook`, `setup`, `security`, `agents`); Actor storage keys are strictly scoped and validated.                                                                         |
| **A02: Cryptographic Failures**                   | HTTPS-only outbound target policy (`https:` required; `http:`, `file:`, `javascript:`, `data:` rejected); zero plaintext secrets in repository or client bundles.                                                                               |
| **A03: Injection**                                | Fastify v5 JSON route schemas + Effect v4 `Schema` strict input decoding; zero shell execution from user input; zero `eval`/`new Function` (blocked by Vite+ type-aware Oxlint); safe SolidJS text bindings; CSV formula prefix neutralization. |
| **A04: Insecure Design**                          | Friendly rate limiting baked into the core Effect service layer (`FriendlyRateLimiter`) with polite concurrency defaults, jitter, and `Retry-After` compliance; explicit finite-state UI eliminates inconsistent states.                        |
| **A05: Security Misconfiguration**                | Security HTTP headers via Fastify `onSend` hook (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`); strict Vite+ type-aware Oxlint security rules.                                                       |
| **A06: Vulnerable & Outdated Components**         | Modern pinned dependency versions (`apify` v4, `crawlee` v4, `effect` v4, `fastify` v5, `vite-plus`, `solid-js` 2.x, `cheerio` 1.2) managed reproducibly via `mise.toml` and audited in CI.                                                     |
| **A07: Identification & Authentication Failures** | Apify API tokens are never accepted in client UI or query parameters; Actor inherits platform runtime credentials via `APIFY_TOKEN` environment variables on server/cloud only.                                                                 |
| **A08: Software & Data Integrity Failures**       | `hk.pkl` pre-commit and pre-push hooks enforce formatting, linting, type safety, and unit tests before code enters version control; deterministic fixtures verify extraction integrity.                                                         |
| **A09: Security Logging & Monitoring Failures**   | Structured `RUN_SUMMARY` tracks `securityBlockedUrls`, `rateLimitEvents`, and `errors` cleanly without leaking sensitive credentials or raw PII into error traces.                                                                              |
| **A10: Server-Side Request Forgery (SSRF)**       | Dedicated `assertSafeTargetUrl()` & `assertSafeResolvedAddress()` guards enforce scheme, hostname, and IP-range blocklists before every crawl or external ATS request.                                                                          |
