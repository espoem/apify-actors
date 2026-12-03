import { load as loadHtml } from 'cheerio';
import { sanitizeExternalUrl } from '@espoem/scraper-core/security';
import {
	buildPzrCanonicalJobUrl,
	type PzrAdvertDetail,
	type PzrRawAtmoskop,
	type PzrSearchAdvert,
} from './apiClient.ts';
import type {
	PraceZaRohemAtmoskopSummary,
	PraceZaRohemJobRecord,
	PzrEducationLevel,
	PzrEmploymentType,
	PzrSalaryCurrency,
	PzrSalaryPeriod,
} from './contracts.ts';
import { canEmitRecruiterPii } from './invariants.ts';

// Linear-time, ReDoS-safe patterns (bounded character classes, no nested quantifiers).
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}\b/g;
const PHONE_PATTERN = /(?:\+420|\+421|00420)?(?:[ \u00A0-]?\d{3}){3}\b/g;

export interface ParsedPzrSalary {
	readonly min: number | null;
	readonly max: number | null;
	readonly currency: PzrSalaryCurrency | null;
	readonly period: PzrSalaryPeriod | null;
}

export interface NormalizePzrJobOptions {
	readonly search?: PzrSearchAdvert | null;
	readonly detail?: PzrAdvertDetail | null;
	readonly extractContacts: boolean;
	readonly scrapedAt?: string;
	readonly sourceQuery?: string | null;
	readonly sourceRegion?: string | null;
}

export function stripHtmlToPlainText(rawHtml: string | null | undefined): string {
	if (!rawHtml) return '';
	const trimmed = rawHtml.trim();
	if (!trimmed) return '';
	const $ = loadHtml(trimmed);
	$('script, style, noscript, iframe, object, embed').remove();
	$('br').replaceWith('\n');
	$('p, div, li, h1, h2, h3, h4, h5, h6, tr').after('\n');
	return $.root()
		.text()
		.replace(/\r\n/g, '\n')
		.replace(/[ \t\u00A0]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function extractEmailsFromText(text: string): readonly string[] {
	if (!text) return [];
	const matches = text.match(EMAIL_PATTERN) ?? [];
	return Array.from(new Set(matches.map((m) => m.trim())));
}

export function extractPhonesFromText(text: string): readonly string[] {
	if (!text) return [];
	const matches = text.match(PHONE_PATTERN) ?? [];
	const normalized: string[] = [];
	for (const match of matches) {
		const cleaned = match
			.replace(/\u00A0/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		const digitCount = cleaned.replace(/\D/g, '').length;
		if (digitCount >= 9 && digitCount <= 14) {
			normalized.push(cleaned);
		}
	}
	return Array.from(new Set(normalized));
}

export function redactContactsInText(text: string): string {
	if (!text) return '';
	return text.replace(EMAIL_PATTERN, '[redacted]').replace(PHONE_PATTERN, (matched) => {
		const digitCount = matched.replace(/\D/g, '').length;
		return digitCount >= 9 && digitCount <= 14 ? '[redacted]' : matched;
	});
}

export function parsePzrSalary(salaryRaw: string | null | undefined): ParsedPzrSalary {
	if (!salaryRaw) {
		return { min: null, max: null, currency: null, period: null };
	}
	const clean = salaryRaw.replace(/\u00A0/g, ' ').trim();
	if (!clean) {
		return { min: null, max: null, currency: null, period: null };
	}

	const lower = clean.toLowerCase();
	let currency: PzrSalaryCurrency | null = null;
	if (lower.includes('kč') || lower.includes('kc') || lower.includes('czk')) {
		currency = 'CZK';
	} else if (lower.includes('eur') || lower.includes('€')) {
		currency = 'EUR';
	} else if (lower.includes('usd') || lower.includes('$')) {
		currency = 'USD';
	}

	let period: PzrSalaryPeriod | null = null;
	if (lower.includes('hod') || lower.includes('/h') || lower.includes('hour')) {
		period = 'hour';
	} else if (lower.includes('měs') || lower.includes('mes') || lower.includes('month')) {
		period = 'month';
	}

	const numberMatches = clean.match(/\d{1,3}(?:[ \u00A0.,]\d{3})+|\d+/g) ?? [];
	const values = numberMatches
		.map((token) => Number.parseInt(token.replace(/[ \u00A0.,]/g, ''), 10))
		.filter((n) => Number.isFinite(n) && n > 0);

	if (values.length === 0) {
		return { min: null, max: null, currency, period };
	}

	if (values.length === 1) {
		const single = values[0];
		const inferredPeriod = period ?? (single < 2000 ? 'hour' : 'month');
		return {
			min: single,
			max: single,
			currency: currency ?? 'CZK',
			period: inferredPeriod,
		};
	}

	const min = Math.min(values[0], values[1]);
	const max = Math.max(values[0], values[1]);
	const inferredPeriod = period ?? (max < 2000 ? 'hour' : 'month');
	return {
		min,
		max,
		currency: currency ?? 'CZK',
		period: inferredPeriod,
	};
}

function parseEpochToIso(value: number | null | undefined): string | null {
	if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
		return null;
	}
	const ms = value < 10_000_000_000 ? value * 1000 : value;
	const date = new Date(ms);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseCoord(value: string | number | undefined): number | null {
	if (value === undefined) return null;
	const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
	return Number.isFinite(parsed) ? parsed : null;
}

function parseDistanceKm(value: number | string | null | undefined): number | null {
	if (value === null || value === undefined) return null;
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	const normalized = value.replace(',', '.');
	const parsed = Number.parseFloat(normalized);
	return Number.isFinite(parsed) ? parsed : null;
}

function normalizeAtmoskop(
	raw: PzrRawAtmoskop | null | undefined,
): PraceZaRohemAtmoskopSummary | null {
	if (!raw) return null;
	const employerSatisfaction =
		typeof raw.employer_satisfaction === 'number' && Number.isFinite(raw.employer_satisfaction)
			? raw.employer_satisfaction
			: null;
	const numberOfReviews =
		typeof raw.number_of_reviews === 'number' && Number.isFinite(raw.number_of_reviews)
			? raw.number_of_reviews
			: null;
	const stars = typeof raw.stars === 'number' && Number.isFinite(raw.stars) ? raw.stars : null;
	const url = sanitizeExternalUrl(raw.url);

	if (employerSatisfaction === null && numberOfReviews === null && stars === null && url === null) {
		return null;
	}

	return {
		employerSatisfaction,
		numberOfReviews,
		stars,
		url,
	};
}

function inferEmploymentTypes(
	properties: Readonly<Record<string, string>>,
): readonly PzrEmploymentType[] {
	const found = new Set<PzrEmploymentType>();
	const combined = Object.values(properties).join(' ').toLowerCase();
	if (
		combined.includes('plný úvazek') ||
		combined.includes('plny uvazek') ||
		combined.includes('hpp')
	) {
		found.add('full-time');
	}
	if (
		combined.includes('částečný') ||
		combined.includes('castecny') ||
		combined.includes('zkrácený')
	) {
		found.add('part-time');
	}
	if (
		combined.includes('brigád') ||
		combined.includes('brigad') ||
		combined.includes('dpp') ||
		combined.includes('dpč')
	) {
		found.add('temporary');
	}
	return Array.from(found);
}

function inferEducationLevel(
	properties: Readonly<Record<string, string>>,
): PzrEducationLevel | null {
	const combined = Object.values(properties).join(' ').toLowerCase();
	if (combined.includes('vysokoškol') || combined.includes('vysokoskol')) return 'university';
	if (
		combined.includes('maturit') ||
		combined.includes('středoškol') ||
		combined.includes('stredoskol')
	) {
		return 'secondary';
	}
	if (
		combined.includes('výuční') ||
		combined.includes('vyucni') ||
		combined.includes('odborné vyučení')
	) {
		return 'apprenticeship';
	}
	if (combined.includes('základní') || combined.includes('zakladni')) return 'elementary';
	if (combined.includes('libovolné') || combined.includes('libovolne')) return 'any';
	return null;
}

const LOCATION_DASH_CHARS = new Set(['-', '\u2013', '\u2014']);
const TRAILING_LOCATION_CHARS = new Set(['-', '\u2013', '\u2014', ' ', '\t', '\u00A0']);

function nonEmptyString(value: string | null | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

function hasTrailingLocationDash(value: string): boolean {
	const trimmed = value.trim();
	return trimmed.length > 0 && LOCATION_DASH_CHARS.has(trimmed[trimmed.length - 1] ?? '');
}

function stripTrailingLocationDashes(value: string): string {
	let end = value.length;
	while (end > 0 && TRAILING_LOCATION_CHARS.has(value[end - 1] ?? '')) {
		end -= 1;
	}
	return value.slice(0, end).trim();
}

function findMunicipalLocationForCity(
	cityBase: string,
	candidates: readonly (string | null | undefined)[],
): string | null {
	const lowerCity = cityBase.toLowerCase();
	for (const candidate of candidates) {
		if (!candidate) continue;
		for (const rawSegment of candidate.split(',')) {
			const cleaned = stripTrailingLocationDashes(rawSegment.trim());
			if (!cleaned || cleaned.length <= cityBase.length) continue;
			if (!cleaned.toLowerCase().startsWith(lowerCity)) continue;

			let idx = cityBase.length;
			while (idx < cleaned.length && (cleaned[idx] === ' ' || cleaned[idx] === '\u00A0')) {
				idx += 1;
			}
			if (idx >= cleaned.length || !LOCATION_DASH_CHARS.has(cleaned[idx] ?? '')) continue;
			idx += 1;
			while (idx < cleaned.length && (cleaned[idx] === ' ' || cleaned[idx] === '\u00A0')) {
				idx += 1;
			}
			if (cleaned.slice(idx).trim().length > 0) {
				return cleaned;
			}
		}
	}
	return null;
}

function resolveLocationCandidate(
	primaryCandidates: readonly (string | null | undefined)[],
	allCandidates: readonly (string | null | undefined)[],
): string | null {
	for (const raw of primaryCandidates) {
		const trimmed = nonEmptyString(raw);
		if (!trimmed) continue;
		const base = stripTrailingLocationDashes(trimmed);
		if (!base) continue;
		if (hasTrailingLocationDash(trimmed)) {
			return findMunicipalLocationForCity(base, allCandidates) ?? base;
		}
		return base;
	}
	return null;
}

interface ResolvedPzrLocation {
	readonly location: string;
	readonly locationDetail: string | null;
	readonly coords?: readonly (string | number)[] | null;
	readonly distance: number | null;
	readonly distanceLabel: string | null;
}

function pickLocation(
	search?: PzrSearchAdvert | null,
	detail?: PzrAdvertDetail | null,
): ResolvedPzrLocation {
	const detailLoc = detail?.location ?? detail?.locations?.[0] ?? null;
	const searchLoc = search?.location ?? null;
	const allCandidates = [
		detailLoc?.place,
		searchLoc?.place,
		detailLoc?.['place-detail'],
		searchLoc?.['place-detail'],
		detailLoc?.label,
		searchLoc?.label,
	];

	const location =
		resolveLocationCandidate(
			[detailLoc?.place, searchLoc?.place, detailLoc?.label, searchLoc?.label],
			allCandidates,
		) ?? '';
	const locationDetail = resolveLocationCandidate(
		[detailLoc?.['place-detail'], searchLoc?.['place-detail'], detailLoc?.label, searchLoc?.label],
		allCandidates,
	);

	const detailDistance = parseDistanceKm(detailLoc?.distance);
	const searchDistance = parseDistanceKm(searchLoc?.distance);
	const detailCoords =
		detailLoc?.coords &&
		parseCoord(detailLoc.coords[0]) !== null &&
		parseCoord(detailLoc.coords[1]) !== null
			? detailLoc.coords
			: undefined;
	const searchCoords =
		searchLoc?.coords &&
		parseCoord(searchLoc.coords[0]) !== null &&
		parseCoord(searchLoc.coords[1]) !== null
			? searchLoc.coords
			: undefined;

	return {
		location,
		locationDetail,
		coords: detailCoords ?? searchCoords,
		distance: detailDistance ?? searchDistance ?? null,
		distanceLabel:
			nonEmptyString(detailLoc?.['distance-str']) ??
			nonEmptyString(searchLoc?.['distance-str']) ??
			null,
	};
}

export function normalizePzrJobRecord(options: NormalizePzrJobOptions): PraceZaRohemJobRecord {
	const { search, detail, extractContacts } = options;
	const jobId = (detail?.id ?? search?.id ?? '').trim();
	const canonicalUrl = buildPzrCanonicalJobUrl(jobId);
	const rawUrl = sanitizeExternalUrl(detail?.['web-url']) ?? canonicalUrl;

	const rawDescParts: string[] = [];
	if (detail?.desc) {
		rawDescParts.push(stripHtmlToPlainText(detail.desc));
	}
	if (detail?.['desc-fields']?.['job-text']) {
		for (const item of detail['desc-fields']['job-text']) {
			if (item.value) {
				const plain = stripHtmlToPlainText(item.value);
				if (plain && !rawDescParts.includes(plain)) {
					rawDescParts.push(plain);
				}
			}
		}
	}
	if (detail?.['desc-fields']?.['company-text']) {
		for (const item of detail['desc-fields']['company-text']) {
			const val = typeof item === 'string' ? item : item.value;
			if (val) {
				const plain = stripHtmlToPlainText(val);
				if (plain && !rawDescParts.includes(plain)) {
					rawDescParts.push(plain);
				}
			}
		}
	}

	const rawDescriptionText = rawDescParts.join('\n\n').trim();
	const rawDescriptionShort = detail?.desc_short ? stripHtmlToPlainText(detail.desc_short) : null;

	const rawJobProperties: Record<string, string> = {};
	for (const prop of detail?.['desc-fields']?.['job-properties'] ?? []) {
		const label = prop.label?.trim();
		const value = prop.value?.trim();
		if (label && value) {
			rawJobProperties[label] = value;
		}
	}

	const emitPii = canEmitRecruiterPii(extractContacts);

	let contactName: string | null = null;
	let contactEmails: readonly string[] = [];
	let contactPhones: readonly string[] = [];
	let descriptionText: string;
	let descriptionShort: string | null;
	const jobProperties: Record<string, string> = {};

	if (emitPii) {
		contactName = detail?.recruiter?.name?.trim() || null;
		const emails = new Set<string>();
		if (detail?.recruiter?.email?.trim()) {
			emails.add(detail.recruiter.email.trim());
		}
		for (const email of extractEmailsFromText(rawDescriptionText)) {
			emails.add(email);
		}
		if (rawDescriptionShort) {
			for (const email of extractEmailsFromText(rawDescriptionShort)) {
				emails.add(email);
			}
		}
		contactEmails = Array.from(emails);

		const phones = new Set<string>();
		if (detail?.recruiter?.phone?.trim()) {
			phones.add(detail.recruiter.phone.trim());
		}
		for (const phone of extractPhonesFromText(rawDescriptionText)) {
			phones.add(phone);
		}
		if (rawDescriptionShort) {
			for (const phone of extractPhonesFromText(rawDescriptionShort)) {
				phones.add(phone);
			}
		}
		contactPhones = Array.from(phones);

		descriptionText = rawDescriptionText;
		descriptionShort = rawDescriptionShort;
		Object.assign(jobProperties, rawJobProperties);
	} else {
		descriptionText = redactContactsInText(rawDescriptionText);
		descriptionShort = rawDescriptionShort ? redactContactsInText(rawDescriptionShort) : null;
		for (const [key, value] of Object.entries(rawJobProperties)) {
			jobProperties[key] = redactContactsInText(value);
		}
	}

	const loc = pickLocation(search, detail);
	const salaryRaw =
		detail?.['salary-detailed']?.trim() ||
		detail?.salary?.trim() ||
		search?.salary?.trim() ||
		detail?.['salary-info']?.trim() ||
		null;
	const parsedSalary = parsePzrSalary(salaryRaw);

	return {
		jobId,
		url: rawUrl,
		canonicalUrl,
		title: (detail?.title ?? search?.title ?? '').trim(),
		company: (detail?.company ?? search?.company ?? '').trim(),
		companyUrl: sanitizeExternalUrl(detail?.['company-web']),
		isAgency: Boolean(search?.['personal-agency']),
		logoUrl: sanitizeExternalUrl(detail?.logo_detail_url ?? search?.logo_list_url),
		location: loc.location,
		locationDetail: loc.locationDetail,
		latitude: parseCoord(loc.coords?.[0]),
		longitude: parseCoord(loc.coords?.[1]),
		distanceKm: loc.distance,
		distanceLabel: loc.distanceLabel,
		salaryRaw,
		salaryMin: parsedSalary.min,
		salaryMax: parsedSalary.max,
		salaryCurrency: parsedSalary.currency,
		salaryPeriod: parsedSalary.period,
		employmentTypes: inferEmploymentTypes(jobProperties),
		requiredEducation: inferEducationLevel(jobProperties),
		descriptionText,
		descriptionShort,
		jobProperties,
		atmoskop: normalizeAtmoskop(detail?.atmoskop ?? search?.atmoskop),
		contactName,
		contactEmails,
		contactPhones,
		cvRequired: detail?.['cv-required'] ?? null,
		replyMethod: detail?.['reply-method']?.trim() || null,
		topped: Boolean(search?.['topped-pzr']),
		valid: detail?.valid ?? search?.valid ?? true,
		publishedAt: parseEpochToIso(detail?.['valid-start'] ?? search?.['valid-start']),
		validThrough: parseEpochToIso(detail?.['valid-end'] ?? search?.['valid-end']),
		ageGroupLabel: detail?.['age-group-str']?.trim() || search?.['age-group-str']?.trim() || null,
		expirationLabel:
			detail?.['expiration-group-str']?.trim() || search?.['expiration-group-str']?.trim() || null,
		scrapedAt: options.scrapedAt ?? new Date().toISOString(),
		sourceQuery: options.sourceQuery ?? null,
		sourceRegion: options.sourceRegion ?? null,
	};
}
