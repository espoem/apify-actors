---
status: accepted
---

# Práce za Rohem ToS Compliance Gate and Recruiter PII Opt-In

Alma Career's B2C Terms of Use (`20250101_B2C_TermsOfUse_Czechia_CZ.pdf`, §4.6, §4.7(e), §4.11, §5.6) and B2B GTC (§5.6, §8.4) prohibit automated bulk extraction of `pracezarohem.cz`, and no public cross-employer search API exists (`integrations.almacareer.com` covers Teamio B2B client-owned listings only). We will build and verify `@espoem/prace-za-rohem-actor` and its shared Workbench integration to be release-ready at any time using recorded fixtures, strict `FriendlyRateLimiter` discipline, and zero auth/CAPTCHA/WAF bypasses, while keeping public Apify Store publication gated behind an explicit human legal sign-off (or written Alma Career consent via `letstalk@almacareer.com`).

Recruiter personal data (`recruiter.name`, `recruiter.email`, `recruiter.phone`, `recruiter.initials`) returned by `/backend-api/web/adverts/<id>` will be redacted by default behind the shared opt-in input flag (`extractContacts`, default `false`), accompanied by a GDPR notice in `input_schema.json` and `docs/SECURITY.md`. A formal `tla-ts` safety invariant must verify that zero recruiter PII fields can reach output records when `extractContacts` is `false`.

## Consequences

- Development, unit tests, `tla-ts` verification, and local Workbench validation proceed without blocking on Alma Career's response.
- Public Apify Store release remains a human-owned exception gate documented in [Wayfinder issue #4](https://github.com/espoem/apify-actors/issues/4) and backed by primary-source findings in [issue #2](https://github.com/espoem/apify-actors/issues/2).
- Any future bypass of rate limits, authentication, or anti-bot controls is explicitly forbidden.
