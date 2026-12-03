export {
	ChargeMeter,
	DeduplicationStore,
	isWithinIncrementalWindow,
	makeChargeMeter,
	makeChargeMeterLayer,
	makeInMemoryDeduplicationLayer,
	makeInMemoryDeduplicationStore,
	type ChargeAttemptResult,
	type ChargeMeterApi,
	type ChargeMeterOptions,
	type DeduplicationStoreApi,
	type ExternalChargeCallback,
	type PpeChargeLedger,
} from '@espoem/scraper-core/guardrails';

export const PPE_EVENTS = {
	JOB_LISTING_SCRAPED: 'job-listing-scraped',
	EXTERNAL_ATS_ENRICHED: 'external-ats-enriched',
} as const;
