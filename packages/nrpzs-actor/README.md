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
