# NRPZS Czech Healthcare Providers Scraper (`nrpzs-providers-scraper`)

Extracts normalized Czech healthcare provider records from the National Registry of Healthcare Providers (**NRPZS**, `nrpzs.uzis.cz`) using `@espoem/nrpzs-scraper`. Every record is validated against `provider.record.v1` including Czech 8-digit **IČO** modulo-11 checksum verification.

## Sample Input

```json
{
	"startUrl": "https://nrpzs.uzis.cz/poskytovatele/?okres=CZ0642",
	"maxRecords": 25,
	"maxRequests": 200,
	"minDelayMs": 1000,
	"extractContacts": false,
	"proxyConfiguration": {
		"useApifyProxy": true,
		"apifyProxyGroups": ["RESIDENTIAL"],
		"apifyProxyCountry": "CZ"
	}
}
```

## Sample Output (`provider.record.v1`)

```json
{
	"ico": "49622668",
	"place_of_care_id": "130941",
	"name": "ORDINACE D s.r.o.",
	"legal_name": "ORDINACE D s.r.o.",
	"provider_type": "Samostatná ordinace lékaře specialisty",
	"specialties": ["všeobecné praktické lékařství"],
	"care_forms": ["ambulantní péče"],
	"address": {
		"region": "Jihomoravský kraj",
		"district": "Brno-město",
		"municipality": "Brno",
		"postal_code": "60200",
		"country_code": "CZ"
	}
}
```

## Pay-Per-Event (PPE) Pricing

| Event             | Trigger                                                  | Suggested Price                    |
| :---------------- | :------------------------------------------------------- | :--------------------------------- |
| `actor-start`     | Charged once on run start                                | `$0.005`                           |
| `provider-record` | Charged once per validated, deduplicated provider record | `$0.003` (`$3.00 / 1,000` records) |

## Licence & GDPR Notice

- **Source data:** NRPZS open healthcare registry published by ÚZIS ČR under **CC BY 4.0**.
- **GDPR / Personal Data:** NRPZS includes sole-practitioner (natural-person) providers' names and business addresses. `extractContacts` (phone, email, website) is **disabled by default**. Ensure you have a lawful basis under GDPR before enabling contact extraction or storing natural-person records.

## Security & Architecture Matrix (STRIDE / OWASP Top 10 / SOLID / Low-Memory)

| Control                                            | Threat / Standard                        | Implementation & Verification                                                                                                                                                                                      |
| :------------------------------------------------- | :--------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host allowlist + DNS IP block + 3xx redirect check | OWASP A10 (SSRF), STRIDE Spoofing/EoP    | `assertSafeTargetUrl`, `assertSafeResolvedAddress`, `assertSafeRedirectTarget` (`nrpzs.uzis.cz` only; IPv4/IPv6 private/loopback/link-local blocked before transport) — `packages/nrpzs-scraper/src/nrpzs.test.ts` |
| Prototype-pollution & control-char rejection       | OWASP A03 (Injection), STRIDE Tampering  | `hasForbiddenKeys` (`__proto__`/`constructor`/`prototype`) + IČO mod-11 + `provider.record.v1` validator — `packages/nrpzs-scraper/src/validator.ts`, `nrpzs.test.ts`                                              |
| 2 MB response cap + bounded timeouts/retries       | STRIDE DoS, OWASP A04                    | `NRPZS_MAX_RESPONSE_BYTES = 2 MiB`, `AbortSignal.timeout` (`15s` default), bounded `429`/`503` retry cap — `packages/nrpzs-scraper/src/scraper.ts`, `nrpzs.test.ts`                                                |
| Zero-secret logging                                | OWASP A02/A09, STRIDE Info Disclosure    | `redactCredentials` scrubs `user:pass@` from warnings/errors; proxy creds never logged or placed in `RUN_SUMMARY` — `nrpzs.test.ts`                                                                                |
| Streaming O(1) memory & SOLID ports                | Performance (≤256 MB RSS), SOLID DIP/SRP | `retainRecords: false` when streaming to `sink` (`Actor.pushData`); pure `./extract` separated from pluggable `Transport`/`RateLimiter`/`ChargeMeter` — `nrpzs.test.ts`                                            |
