# EMA EPAR Human Medicines Scraper (`ema-epar-medicines-scraper`)

Extracts normalized European Medicines Agency (**EMA**) EPAR human medicine records from `www.ema.europa.eu` using `@espoem/ema-epar-scraper`. Every record is validated against `medicine.record.v1` and includes the mandatory EMA reuse acknowledgement.

## Sample Input

```json
{
	"eparUrls": [
		"https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic",
		"https://www.ema.europa.eu/en/medicines/human/EPAR/humira"
	],
	"maxRecords": 25,
	"maxRequests": 100,
	"minDelayMs": 6000,
	"proxyConfiguration": {
		"useApifyProxy": true,
		"apifyProxyGroups": ["RESIDENTIAL"],
		"apifyProxyCountry": "CZ"
	}
}
```

## Sample Output (`medicine.record.v1`)

```json
{
	"product_number": "EMEA/H/C/004174",
	"name": "Ozempic",
	"active_substance": "semaglutide",
	"therapeutic_areas": ["Diabetes Mellitus, Type 2"],
	"atc_code": "A10BJ06",
	"authorisation_status": "authorised",
	"authorised_on": "2018-02-08",
	"marketing_authorisation_holder": "Novo Nordisk A/S",
	"epar_url": "https://www.ema.europa.eu/en/medicines/human/EPAR/ozempic",
	"acknowledgement": {
		"source": "ema",
		"licence": "EMA legal notice",
		"notice_url": "https://www.ema.europa.eu/en/about-us/legal-notice",
		"credited_to": "European Medicines Agency"
	}
}
```

## Pay-Per-Event (PPE) Pricing

| Event             | Trigger                                                  | Suggested Price                    |
| :---------------- | :------------------------------------------------------- | :--------------------------------- |
| `actor-start`     | Charged once on run start                                | `$0.005`                           |
| `medicine-record` | Charged once per validated, deduplicated medicine record | `$0.003` (`$3.00 / 1,000` records) |

## Licence & Attribution

- **Source data:** European Medicines Agency (EMA). Reproduction is authorised provided the source is acknowledged per the [EMA legal notice](https://www.ema.europa.eu/en/about-us/legal-notice). Every emitted record carries the mandatory `acknowledgement` object.

## Security & Architecture Matrix (STRIDE / OWASP Top 10 / SOLID / Low-Memory)

| Control                                            | Threat / Standard                        | Implementation & Verification                                                                                                                                                                                                  |
| :------------------------------------------------- | :--------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host allowlist + DNS IP block + 3xx redirect check | OWASP A10 (SSRF), STRIDE Spoofing/EoP    | `assertSafeTargetUrl`, `assertSafeResolvedAddress`, `assertSafeRedirectTarget` (`www.ema.europa.eu` only; IPv4/IPv6 private/loopback/link-local blocked before transport) — `packages/ema-epar-scraper/src/ema.test.ts`        |
| Prototype-pollution & strict schema validation     | OWASP A03 (Injection), STRIDE Tampering  | `hasForbiddenKeys` (`__proto__`/`constructor`/`prototype`) + `medicine.record.v1` validator (`EMEA/H/C/` non-zero, ATC, ISO calendar date, mandatory EMA notice) — `packages/ema-epar-scraper/src/validator.ts`, `ema.test.ts` |
| 2 MB response cap + bounded timeouts/retries       | STRIDE DoS, OWASP A04                    | `EMA_MAX_RESPONSE_BYTES = 2 MiB`, `AbortSignal.timeout` (`15s` default), bounded `429`/`503` retry cap — `packages/ema-epar-scraper/src/scraper.ts`, `ema.test.ts`                                                             |
| Zero-secret logging                                | OWASP A02/A09, STRIDE Info Disclosure    | `redactCredentials` scrubs `user:pass@` from warnings/errors; proxy creds never logged or placed in `RUN_SUMMARY` — `ema.test.ts`                                                                                              |
| Streaming O(1) memory & SOLID ports                | Performance (≤256 MB RSS), SOLID DIP/SRP | `retainRecords: false` when streaming to `sink` (`Actor.pushData`); pure `./extract` separated from pluggable `Transport`/`RateLimiter`/`ChargeMeter` — `ema.test.ts`                                                          |
