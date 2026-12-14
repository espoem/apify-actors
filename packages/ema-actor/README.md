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
