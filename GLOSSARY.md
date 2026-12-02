# Jobs.cz Scraper

Domain terminology for extracting, normalizing, and delivering Czech and English job listings from Jobs.cz.

## Language

**Language Mutation (`languageMutation`)**:
The Jobs.cz URL locale variant (`cs` for `/prace/` or `en` for `/en/jobs/`) that served the listing, independent of the language in which the job description itself is written.
_Avoid_: Content language, ad language

**Canonical URL (`canonicalUrl`)**:
The stable Jobs.cz listing or microsite URL with transient search and tracking query parameters (`searchId`, `rps`, `impressionId`, `ep`) stripped.
_Avoid_: Clean URL, raw URL

**Published Relative Raw (`publishedRelativeRaw`)**:
The verbatim date or countdown badge text rendered by Jobs.cz (such as `"30. listopadu"`, `"Přidáno před 2 hodinami"`, or `"Končí za 4 hodiny"`), preserved for traceability even when the badge represents an expiry countdown rather than a publication date.
_Avoid_: Relative date, badge text

**Valid Through (`validThrough`)**:
The ISO-8601 timestamp when a job listing expires, derived from structured metadata or an expiry countdown badge (such as `"Končí za 4 hodiny"`).
_Avoid_: Expiry date, deadline

**Capybara Microsite**:
A branded employer career portal hosted on a `*.jobs.cz` subdomain (such as `manpower.jobs.cz` or `o2.jobs.cz`) whose full job detail is served by LMC's Capybara GraphQL widget API rather than static HTML.
_Avoid_: External ATS, career page
