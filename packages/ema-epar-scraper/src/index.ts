export {
	EMA_ACKNOWLEDGEMENT,
	EMA_SPEC,
	extractEmaListLinks,
	extractMedicineCandidate,
	extractMedicineFromHtml,
	validateMedicineRecord,
	type AuthorisationStatus,
	type EmaAcknowledgement,
	type MedicineCandidate,
	type MedicineRecord,
	type RecordIssue,
	type RecordValidation,
} from './extract.ts';

export {
	EMA_ALLOWED_HOSTS,
	EMA_MAX_RESPONSE_BYTES,
	EMA_PPE_EVENTS,
	noopChargeCallback,
	scrapeEma,
	scrapeEmaEffect,
	type EmaScrapeDeps,
	type EmaScrapeInput,
	type EmaScrapeResult,
	type EmaScrapeTelemetry,
	type EmaTransport,
	type HttpResponseLike,
} from './scraper.ts';
