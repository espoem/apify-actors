# Práce za Rohem Scraper (`@espoem/prace-za-rohem-actor`)

Extract normalized Czech job listings from **Práce za Rohem** (`pracezarohem.cz`) with geo-radius search, native Czech filter codebooks, optional ARES and Atmoskop enrichments, strict GDPR opt-in contact redaction, friendly rate limiting, and Pay-Per-Event (PPE) metering.

## Features

- **Geo-Radius & Region Search**: Resolves free-text Czech locations (such as `Praha`, `Brno`, `Ostrava`) via `/backend-api/web/address/autocomplete` to `@lat,lon` coordinates with configurable `radiusKm` (`1–100`), or targets any of the 14 Czech regions (`kraje`).
- **Native Czech Filter Codebooks**: Maps `employmentTypes` (`full-time`, `part-time`, `temporary`), `educationLevel` (`any`, `elementary`, `apprenticeship`, `secondary`, `university`), `salaryMin`, `salaryPeriod` (`month`, `hour`), and `sortBy` (`time`, `distance`).
- **Pagination Offset Ceiling Guard (`start <= 5000`)**: Formally verified via `tla-ts` to never request `start > 5000` (avoiding backend HTTP 500 errors). Supports opt-in `partitionByRegion: true` across all 14 Czech kraje for nationwide runs.
- **GDPR Contact Extraction Opt-In (`extractContacts`)**: Disabled by default (`false`). When `false`, all recruiter personal data (`recruiter.name`, `recruiter.email`, `recruiter.phone`, `recruiter.initials`, plus emails/phones in HTML descriptions) is redacted. Setting `extractContacts: true` automatically enables `includeDetails: true`.
- **Opt-In External Enrichments (Extra PPE Events)**:
  - Native `atmoskop` summary fields are included at no extra cost.
  - `includeCompanyInfo: true` enriches employers from the official Czech ARES registry (`ares.gov.cz`) with per-company in-memory caching (billed once per unique company via `company-info`).
  - `includeEmployerRating: true` fetches detailed Atmoskop ratings (`www.atmoskop.cz`) with per-company caching (billed via `employer-rating`).
- **Security & Friendly Rate Limiting**: Enforces HTTPS-only host allowlists, DNS-rebinding protection (`assertSafeResolvedAddress`), unallowlisted redirect rejection, 2 MB response size caps, plain-text HTML stripping, CSV formula neutralization, and conservative per-host spacing (`maxConcurrency: 4`, `requestDelayMs: 500` with jitter).

## Compliance Note

See `docs/adr/0001-prace-za-rohem-tos-compliance-gate.md` and `docs/SECURITY.md`. This actor never bypasses authentication, CAPTCHAs, WAFs, or rate limits. Public Apify Store publication requires explicit legal sign-off / Alma Career consent.

## Local Usage

```bash
# Run locally with Node 26
bun run start:prace-za-rohem

# Launch the shared multi-actor Workbench on http://localhost:3000
bun run dev

# Build standalone cloud bundle and push to Apify
bun --filter @espoem/prace-za-rohem-actor apify:push
```
