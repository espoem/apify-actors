# Jobs.cz Apify Actor & Deep-Module TypeScript SDK

A security-hardened, bilingual (Czech & English) **Jobs.cz** scraper and Apify Actor engineered with **TypeScript**, **Effect v4**, **Apify SDK v4**, **Crawlee v4**, **SolidJS 2.x**, **Solid Primitives**, **TanStack**, **Fastify v5**, **Vite+** (`vp` — unified build, type-aware Oxlint, hard-tab Oxfmt, Vitest + V8 coverage, and `vp pack`), **mise**, and **hk**.

## Highlights

- **Deep-Module Architecture**: Six focused Effect v4 modules behind a narrow public SDK (`packages/jobs-cz-actor/src/scraper/index.ts`, bundled as ESM + `.d.ts` via `vp pack`) and Apify Actor entrypoint (`packages/jobs-cz-actor/src/actor/main.ts`).
- **Full Jobs.cz Search & Bilingual Support**: Compiles both Czech (`jobs.cz/prace/...`) and English (`jobs.cz/en/jobs/...`) mutation URLs with automatic alternate-language fallback, commute radius, salary floors, work mode, employment types, education, languages, employer filter, and incremental date windowing.
- **4-Tier Multi-Template Extraction**: Extracts structured listings via `JSON-LD (JobPosting)` → `Jobs.cz Standard DOM` → `Branded Employer Microsite` → `External ATS`, plus ReDoS-safe recruiter email & phone parsing.
- **Friendly Rate Limiting & Security Hardening**: Jittered per-host pacing, `Retry-After` backoff, SSRF allowlist & private-IP/DNS blocking, CSV formula-injection neutralization, Fastify v5 JSON route schemas, and full STRIDE + OWASP Top 10 coverage.
- **Pure SolidJS 2.x Local Actor Workbench UI**: Zero React dependencies. Built with SolidJS 2.x, Solid Primitives (`storage`, `scheduled`, `keyboard`), TanStack Solid Query v6, TanStack Table v9, and Fastify v5 over an explicit finite-state reducer, featuring 5 structurally unique UI prototypes (varying layouts, navigation placement, font pairings, and themes).

## Quickstart (Managed by `mise`, `hk` & `Vite+`)

```bash
# 1. Install pinned runtime toolchain (Node 26, bun, hk, apify-cli)
mise install

# 2. Install dependencies (including Vite+) & wire Git commit hooks
mise run setup

# 3. Verify formatting (hard tabs), type-aware lint, typecheck, and Vitest suite
mise run check

# 4. Run Vitest coverage report or bundle the ESM + .d.ts SDK
bun run test:coverage
bun run pack:sdk

# 5. Launch the Fastify v5 + SolidJS 2.x Workbench on http://localhost:3000
mise run workbench

# 6. Execute the Apify Actor locally
mise run actor-run
```

## Library Usage

```ts
import { runJobsCzScrape } from '@espoem/jobs-cz-actor';

const result = await runJobsCzScrape(
	{
		searchQueries: ['TypeScript'],
		locations: ['Praha'],
		languageMutation: 'auto',
		fallbackToAlternateLanguage: true,
		maxItems: 25,
		publishedWithinDays: 14,
	},
	{ mode: 'live' },
);

console.log(result.telemetry, result.records.length);
```

## Documentation

- [Architecture & Mermaid Diagrams](./docs/ARCHITECTURE.md)
- [Apify Setup & Deployment Guide](./docs/APIFY_SETUP.md)
- [Operations Runbook](./docs/RUNBOOK.md)
- [Security Threat Model (STRIDE & OWASP Top 10)](./docs/SECURITY.md)
- [Agent Engineering Constitution](./AGENTS.md)
