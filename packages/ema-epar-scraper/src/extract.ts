import { load as loadHtml, type CheerioAPI } from 'cheerio';
import {
	definition,
	definitionOnce,
	listItems,
	setIfPresent,
	squash,
	textOf,
	type Selection,
} from './pageFields.ts';
import {
	validateMedicineRecord,
	type AuthorisationStatus,
	type EmaAcknowledgement,
	type MedicineRecord,
	type RecordIssue,
	type RecordValidation,
} from './validator.ts';

export const EMA_ACKNOWLEDGEMENT: EmaAcknowledgement = Object.freeze({
	source: 'ema',
	licence: 'EMA legal notice',
	notice_url: 'https://www.ema.europa.eu/en/about-us/legal-notice',
	credited_to: 'European Medicines Agency',
});

export const EMA_SPEC = Object.freeze({
	name: 'EMA',
	contract: 'medicine.record.v1',
	detailLinkSelector:
		'a[href*="/medicines/human/EPAR/"]:not([href$="/EPAR/"]):not([href$="/EPAR"]):not([rel="next"])',
	listLinkSelector: 'a[rel="next"]',
	requiredFields: [
		'product_number',
		'name',
		'active_substance',
		'authorisation_status',
		'marketing_authorisation_holder',
	] as const,
	optionalFields: ['therapeutic_areas', 'atc_code', 'authorised_on'] as const,
});

export type MedicineCandidate = Record<string, unknown>;

const PAGE_DATE = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/;

function isoDate(text: string): string {
	const match = PAGE_DATE.exec(text);
	return match === null ? text : `${match[3]}-${match[2]}-${match[1]}`;
}

function leadingText($: CheerioAPI, value: Selection): string {
	const first = value.first().children('div').first().contents().first();
	return first.length > 0 && String(first.get(0)?.type) === 'text'
		? squash($(first).text())
		: textOf(value);
}

export function extractMedicineCandidate($: CheerioAPI, pageUrl: string): MedicineCandidate {
	const therapeuticArea = definition($, 'Therapeutic area (MeSH)');
	const areas = listItems($, therapeuticArea);
	const status =
		$('[data-medicine-status]').first().attr('data-medicine-status') ?? textOf($('.status-title'));
	const candidate: MedicineCandidate = {
		product_number: definitionOnce($, 'EMA product number'),
		name: textOf(definition($, 'Name of medicine')) || squash($('h1').first().text()),
		active_substance: textOf(definition($, 'Active substance')),
		therapeutic_areas:
			areas.length > 0 || textOf(therapeuticArea) === '' ? areas : [textOf(therapeuticArea)],
		authorisation_status: squash(status).toLowerCase(),
		marketing_authorisation_holder: leadingText($, definition($, 'Marketing authorisation holder')),
		epar_url: pageUrl,
		acknowledgement: { ...EMA_ACKNOWLEDGEMENT },
	};
	setIfPresent(
		candidate,
		'atc_code',
		textOf(definition($, 'Anatomical therapeutic chemical (ATC) code')),
	);
	setIfPresent(
		candidate,
		'authorised_on',
		isoDate(textOf(definition($, 'Marketing authorisation issued'))),
	);
	return candidate;
}

/** Zero-network convenience wrapper taking raw HTML string. */
export function extractMedicineFromHtml(html: string, pageUrl: string): RecordValidation {
	const $ = loadHtml(html);
	return validateMedicineRecord(extractMedicineCandidate($, pageUrl));
}

export function extractEmaListLinks(
	$: CheerioAPI,
	baseUrl: string,
): { readonly detailUrls: readonly string[]; readonly nextListUrls: readonly string[] } {
	const resolveLinks = (selector: string): string[] => {
		const urls: string[] = [];
		$(selector).each((_, element) => {
			const href = $(element).attr('href')?.trim();
			if (!href) return;
			try {
				urls.push(new URL(href, baseUrl).toString());
			} catch {
				// Ignore malformed relative hrefs; SSRF policy enforces valid URLs downstream.
			}
		});
		return [...new Set(urls)];
	};
	return {
		detailUrls: resolveLinks(EMA_SPEC.detailLinkSelector),
		nextListUrls: resolveLinks(EMA_SPEC.listLinkSelector),
	};
}

export {
	validateMedicineRecord,
	type AuthorisationStatus,
	type EmaAcknowledgement,
	type MedicineRecord,
	type RecordIssue,
	type RecordValidation,
};
