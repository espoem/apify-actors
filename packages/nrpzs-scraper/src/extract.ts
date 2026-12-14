import { load as loadHtml, type CheerioAPI } from 'cheerio';
import { DISTRICT_BY_CODE, type DistrictInfo } from './districts.ts';
import {
	labelled,
	labelledOnce,
	setIfPresent,
	squash,
	textOf,
	type Selection,
} from './pageFields.ts';
import {
	hasValidIcoChecksum,
	validateProviderRecord,
	type GeoPoint,
	type ProviderAddress,
	type ProviderContacts,
	type ProviderRecord,
	type RecordIssue,
	type RecordValidation,
} from './validator.ts';

export type ListContext = Readonly<Record<string, string>>;
export type ProviderCandidate = Record<string, unknown>;

export const NRPZS_SPEC = Object.freeze({
	name: 'NRPZS',
	contract: 'provider.record.v1',
	detailLinkSelector: 'a.button[href^="detail-"], a.button[href^="/detail-"]',
	listLinkSelector: 'ul.pagination li.arrow a',
	requiredFields: [
		'ico',
		'place_of_care_id',
		'name',
		'provider_type',
		'specialties',
		'address.region',
		'address.district',
		'address.postal_code',
	] as const,
	optionalFields: [
		'legal_name',
		'care_forms',
		'geo.latitude',
		'geo.longitude',
		'contacts',
	] as const,
});

const LAT_LNG = /L\.latLng\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*\)/;
const MAILTO = /Mailto\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)/;
const POSTAL_LINE = /^([0-9]{3} ?[0-9]{2}) (.+)$/;
const TLD = /^(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const FILE_EXTENSIONS = new Set([
	'html',
	'htm',
	'php',
	'asp',
	'aspx',
	'jsp',
	'pdf',
	'txt',
	'doc',
	'docx',
	'jpg',
	'png',
]);
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function districtOfList($: CheerioAPI): ListContext | undefined {
	const selected = $('select[name="okres"] option[selected]');
	if (selected.length !== 1) {
		return undefined;
	}
	const known = DISTRICT_BY_CODE.get(selected.attr('value') ?? '');
	return known !== undefined && squash(selected.text()) === known.district
		? { district: known.district, region: known.region }
		: undefined;
}

function linesOf($: CheerioAPI, paragraph: Selection): string[] {
	const lines: string[] = [];
	let current = '';
	for (const node of paragraph.first().contents().toArray()) {
		if ('name' in node && node.name === 'br') {
			lines.push(current);
			current = '';
		} else {
			current += $(node).text();
		}
	}
	lines.push(current);
	return lines.map(squash).filter((line) => line !== '');
}

function splitStreet(line: string): { street: string; houseNumber: string } {
	const cut = line.lastIndexOf(' ');
	const tail = cut < 0 ? '' : line.slice(cut + 1);
	return /^[0-9]/.test(tail)
		? { street: line.slice(0, cut), houseNumber: tail }
		: { street: line, houseNumber: '' };
}

function readAddress($: CheerioAPI, context: ListContext): Record<string, unknown> {
	const lines = linesOf($, labelled($, 'Adresa poskytování'));
	const last = lines.at(-1) ?? '';
	const postal = POSTAL_LINE.exec(last);
	const address: Record<string, unknown> = {
		region: context['region'] ?? '',
		district: context['district'] ?? '',
		municipality: postal?.[2] ?? last,
		postal_code: (postal?.[1] ?? '').replace(' ', ''),
		country_code: 'CZ',
	};
	if (lines.length > 1) {
		const { street, houseNumber } = splitStreet(lines[0] ?? '');
		setIfPresent(address, 'street', street);
		setIfPresent(address, 'house_number', houseNumber);
	}
	return address;
}

const unique = (values: string[]): string[] => [...new Set(values.filter((value) => value !== ''))];

const toCoordinate = (raw: string | undefined): number | string =>
	Number.isFinite(Number(raw)) && raw !== '' ? Number(raw) : (raw ?? '');

function readCare($: CheerioAPI): { careForms: string[]; specialties: string[] } {
	const table = $('table')
		.filter((_, element) => $(element).find('thead th').first().text().trim() === 'Forma péče')
		.first();
	return {
		careForms: unique(
			table
				.find('tbody tr th')
				.map((_, cell) => squash($(cell).text()))
				.get(),
		),
		specialties: unique(
			table
				.find('tbody tr td')
				.map((_, cell) => squash($(cell).text()))
				.get(),
		),
	};
}

function readGeo($: CheerioAPI): Record<string, unknown> | undefined {
	const script = $('script')
		.toArray()
		.map((element) => $(element).html() ?? '')
		.find((code) => LAT_LNG.test(code));
	const match = script === undefined ? null : LAT_LNG.exec(script);
	if (match === null) {
		return undefined;
	}
	return { latitude: toCoordinate(match[1]), longitude: toCoordinate(match[2]) };
}

export function websiteOf(href: string, pageUrl: string): string {
	if (HAS_SCHEME.test(href) || href.startsWith('///') || /[\s\\]/u.test(href)) {
		return href;
	}
	const candidate = href.startsWith('//')
		? `${new URL(pageUrl).protocol}${href}`
		: `http://${href}`;
	const url = URL.canParse(candidate) ? new URL(candidate) : undefined;
	const labels = url?.hostname.split('.') ?? [];
	const tld = labels.at(-1) ?? '';
	if (
		url === undefined ||
		labels.length < 2 ||
		!TLD.test(tld) ||
		FILE_EXTENSIONS.has(tld) ||
		!labels.every((label) => HOST_LABEL.test(label))
	) {
		return href;
	}
	const rest = `${url.pathname}${url.search}${url.hash}`;
	return `${url.protocol}//${url.host}${rest === '/' ? '' : rest}`;
}

function readContacts($: CheerioAPI, pageUrl: string): Record<string, unknown> | undefined {
	const contacts: Record<string, unknown> = {};
	setIfPresent(contacts, 'phone', textOf(labelled($, 'Telefon')));
	const mail = MAILTO.exec(labelled($, 'E-mail').first().find('script').html() ?? '');
	if (mail !== null) {
		contacts['email'] = `${mail[1] ?? ''}@${mail[2] ?? ''}`;
	}
	const href = (labelled($, 'Web').first().find('a').attr('href') ?? '').trim();
	setIfPresent(contacts, 'website', href === '' ? '' : websiteOf(href, pageUrl));
	return Object.keys(contacts).length > 0 ? contacts : undefined;
}

export function extractProviderCandidate(
	$: CheerioAPI,
	context: ListContext = {},
	pageUrl = 'https://nrpzs.uzis.cz/',
	options: { readonly extractContacts?: boolean } = {},
): ProviderCandidate {
	const care = readCare($);
	const candidate: ProviderCandidate = {
		ico: labelledOnce($, 'IČO'),
		place_of_care_id: labelledOnce($, 'ID záznamu'),
		name: squash($('h1').first().text()),
		provider_type:
			textOf(labelled($, 'Druh zařízení')) || textOf(labelled($, 'Druh poskytovatele')),
		specialties: care.specialties,
		care_forms: care.careForms,
		address: readAddress($, context),
	};
	setIfPresent(candidate, 'legal_name', textOf(labelled($, 'Název poskytovatele')));
	const geo = readGeo($);
	if (geo !== undefined) {
		candidate['geo'] = geo;
	}
	if (options.extractContacts !== false) {
		const contacts = readContacts($, pageUrl);
		if (contacts !== undefined) {
			candidate['contacts'] = contacts;
		}
	}
	return candidate;
}

/** Zero-network convenience wrapper taking raw HTML string. */
export function extractProviderFromHtml(
	html: string,
	context: ListContext = {},
	pageUrl = 'https://nrpzs.uzis.cz/',
	options: { readonly extractContacts?: boolean } = {},
): RecordValidation {
	const $ = loadHtml(html);
	return validateProviderRecord(extractProviderCandidate($, context, pageUrl, options));
}

export function extractListLinks(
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
		detailUrls: resolveLinks(NRPZS_SPEC.detailLinkSelector),
		nextListUrls: resolveLinks(NRPZS_SPEC.listLinkSelector),
	};
}

export {
	DISTRICT_BY_CODE,
	hasValidIcoChecksum,
	validateProviderRecord,
	type DistrictInfo,
	type GeoPoint,
	type ProviderAddress,
	type ProviderContacts,
	type ProviderRecord,
	type RecordIssue,
	type RecordValidation,
};
