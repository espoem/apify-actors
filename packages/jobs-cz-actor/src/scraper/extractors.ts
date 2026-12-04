import * as cheerio from 'cheerio';
import type { CapybaraJobAdPayload } from './capybara.ts';
import type {
	EducationLevel,
	EmploymentType,
	NormalizedJobRecord,
	ResolvedLanguage,
	SourceTemplate,
	WorkMode,
} from './contracts.ts';
import {
	extractLanguages,
	extractRecruiterContacts,
	normalizeEducationLevel,
	normalizeEmploymentTypes,
	normalizeExpiryDate,
	normalizePublishedDate,
	normalizeSalary,
	normalizeUpdatedDate,
	normalizeWorkMode,
	stripInvisibleChars,
	stripInvisibleCharsMultiline,
} from './normalizers.ts';
import { isJobsCzBrandedSubdomain, isJobsCzHost, sanitizeExternalUrl } from './security.ts';
import { classifyJobsCzUrl, stripTrackingParams } from './urlCompiler.ts';

export interface SearchCardSummary {
	readonly jobId: string;
	readonly title: string;
	readonly company: string;
	readonly location: string;
	readonly detailUrl: string;
	readonly salaryRaw: string | null;
	readonly publishedRelativeRaw: string | null;
	readonly languageMutation: ResolvedLanguage;
	readonly tags?: readonly string[];
}

export interface SearchPageExtraction {
	readonly languageMutation: ResolvedLanguage;
	readonly cards: readonly SearchCardSummary[];
	readonly nextPageUrl: string | null;
	readonly totalCountHint: number | null;
}

export interface JobDetailDraft {
	readonly jobId: string;
	readonly url: string;
	readonly canonicalUrl: string;
	readonly applyUrl: string;
	readonly languageMutation: ResolvedLanguage;
	readonly sourceTemplate: SourceTemplate;
	readonly isExternalAts: boolean;
	readonly title: string;
	readonly company: string;
	readonly companyUrl: string | null;
	readonly location: string;
	readonly localityRegion: string | null;
	readonly latitude: number | null;
	readonly longitude: number | null;
	readonly workMode: WorkMode;
	readonly employmentTypes: readonly EmploymentType[];
	readonly categories: readonly string[];
	readonly salaryRaw: string | null;
	readonly benefits: readonly string[];
	readonly requiredEducation: EducationLevel | null;
	readonly requiredLanguages: readonly string[];
	readonly descriptionText: string;
	readonly contactName: string | null;
	readonly contactEmails: readonly string[];
	readonly contactPhones: readonly string[];
	readonly publishedAt: string | null;
	readonly updatedAt: string | null;
	readonly publishedRelativeRaw: string | null;
	readonly validThrough: string | null;
	readonly externalAtsUrl: string | null;
}

interface JsonLdAddress {
	readonly streetAddress?: string;
	readonly addressLocality?: string;
	readonly addressRegion?: string;
	readonly postalCode?: string;
}

interface JsonLdPlace {
	readonly address?: JsonLdAddress;
	readonly geo?: {
		readonly latitude?: number | string;
		readonly longitude?: number | string;
	};
}

interface JsonLdJobPosting {
	readonly '@type'?: string | readonly string[];
	readonly title?: string;
	readonly description?: string;
	readonly datePosted?: string;
	readonly dateModified?: string;
	readonly validThrough?: string;
	readonly employmentType?: string | readonly string[];
	readonly jobLocationType?: string;
	readonly hiringOrganization?: {
		readonly name?: string;
		readonly sameAs?: string;
	};
	readonly jobLocation?: JsonLdPlace | readonly JsonLdPlace[];
	readonly baseSalary?: {
		readonly currency?: string;
		readonly value?: {
			readonly minValue?: number | string;
			readonly maxValue?: number | string;
			readonly value?: number | string;
			readonly unitText?: string;
		};
	};
	readonly jobBenefits?: string | readonly string[];
	readonly educationRequirements?: string | { readonly credentialCategory?: string };
	readonly occupationalCategory?: string | readonly string[];
}

interface JsonLdOrganization {
	readonly '@type'?: string | readonly string[];
	readonly name?: string;
	readonly sameAs?: string;
	readonly url?: string;
}

interface JsonLdBundle {
	readonly jobPosting: JsonLdJobPosting | null;
	readonly organization: JsonLdOrganization | null;
	readonly breadcrumbs: readonly string[];
}

function cleanText(raw: string | null | undefined): string {
	if (!raw) return '';
	return stripInvisibleChars(raw);
}

const RESIDUAL_HTML_ENTITIES: Readonly<Record<string, string>> = {
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&#39;': "'",
	'&apos;': "'",
	'&nbsp;': ' ',
	'&ndash;': '–',
	'&mdash;': '—',
	'&hellip;': '…',
};

function decodeResidualHtmlEntities(text: string): string {
	return text.replace(
		/&(?:amp|lt|gt|quot|#39|apos|nbsp|ndash|mdash|hellip);/gi,
		(entity) => RESIDUAL_HTML_ENTITIES[entity.toLowerCase()] ?? entity,
	);
}

function extractReadableHtmlText(
	$: cheerio.CheerioAPI,
	root?: ReturnType<cheerio.CheerioAPI>,
): string {
	const target = root ? root.clone() : $('body').length ? $('body').clone() : $.root().clone();
	target.find('script, style').remove();
	target.find('br').replaceWith('\n');
	target.find('li').each((_idx, el) => {
		const node = $(el);
		const text = node.text().trimStart();
		if (!/^[-•*]\s/.test(text)) {
			node.prepend('- ');
		}
		node.after('\n');
	});
	target.find('ul, ol').each((_idx, el) => {
		const node = $(el);
		node.before('\n\n');
		node.after('\n\n');
	});
	target.find('h1, h2, h3, h4, h5, h6').each((_idx, el) => {
		const node = $(el);
		node.before('\n\n');
		node.after('\n');
	});
	target.find('p, div, section, article, blockquote').each((_idx, el) => {
		$(el).after('\n\n');
	});
	target.find('tr').each((_idx, el) => {
		$(el).after('\n');
	});
	target.find('td, th').each((_idx, el) => {
		$(el).after(' ');
	});
	return stripInvisibleCharsMultiline(decodeResidualHtmlEntities(target.text()));
}

function resolveAbsoluteUrl(href: string | undefined, baseUrl: string): string | null {
	if (!href) return null;
	try {
		return sanitizeExternalUrl(new URL(href, baseUrl).toString());
	} catch {
		return null;
	}
}

interface BetaRscSearchItem {
	readonly advertId: string;
	readonly recruitmentId: string | null;
	readonly careerPageUrl: string | null;
	readonly title: string | null;
	readonly language: ResolvedLanguage | null;
	readonly companyName: string | null;
	readonly locations: readonly string[];
	readonly salaryRaw: string | null;
	readonly publishedAt: string | null;
	readonly jobTypeTags: readonly string[];
}

interface BetaRscSearchData {
	readonly totalItems: number | null;
	readonly items: readonly BetaRscSearchItem[];
	readonly itemsById: ReadonlyMap<string, BetaRscSearchItem>;
}

const BETA_RSC_JOB_TYPE_LABELS: Readonly<Record<string, string>> = {
	FULL_TIME: 'Full-time',
	PART_TIME: 'Part-time',
	CONTRACT: 'Contractor',
	INTERNSHIP: 'Internship',
	TEMPORARY: 'Temporary',
};

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function extractNextFlightStream($: cheerio.CheerioAPI): string {
	const chunks: string[] = [];
	const marker = 'self.__next_f.push(';

	$('script').each((_idx, el) => {
		const text = $(el).text();
		if (!text.includes(marker)) return;

		let cursor = 0;
		while (cursor < text.length) {
			const start = text.indexOf(marker, cursor);
			if (start === -1) break;
			let pos = start + marker.length;

			while (pos < text.length && /\s/.test(text[pos])) pos += 1;
			if (text[pos] !== '[') {
				cursor = pos + 1;
				continue;
			}
			pos += 1;
			while (pos < text.length && /\s/.test(text[pos])) pos += 1;
			if (text[pos] !== '1') {
				cursor = pos + 1;
				continue;
			}
			pos += 1;
			while (pos < text.length && /\s/.test(text[pos])) pos += 1;
			if (text[pos] !== ',') {
				cursor = pos + 1;
				continue;
			}
			pos += 1;
			while (pos < text.length && /\s/.test(text[pos])) pos += 1;
			if (text[pos] !== '"') {
				cursor = pos + 1;
				continue;
			}

			const quoteStart = pos;
			pos += 1;
			let escaped = false;
			while (pos < text.length) {
				const ch = text[pos];
				if (escaped) {
					escaped = false;
				} else if (ch === '\\') {
					escaped = true;
				} else if (ch === '"') {
					break;
				}
				pos += 1;
			}

			if (pos >= text.length || text[pos] !== '"') break;
			const literal = text.slice(quoteStart, pos + 1);
			try {
				const decoded = JSON.parse(literal) as unknown;
				if (typeof decoded === 'string') {
					chunks.push(decoded);
				}
			} catch {
				// Ignore malformed flight literal
			}
			cursor = pos + 1;
		}
	});

	return chunks.join('');
}

function extractBalancedJsonArray(
	source: string,
	openBracketIndex: number,
	maxLen: number = 800_000,
): string | null {
	if (source[openBracketIndex] !== '[') return null;
	let depth = 0;
	let inString = false;
	let escaped = false;
	const endLimit = Math.min(source.length, openBracketIndex + maxLen);

	for (let i = openBracketIndex; i < endLimit; i += 1) {
		const ch = source[i];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
		} else if (ch === '[') {
			depth += 1;
		} else if (ch === ']') {
			depth -= 1;
			if (depth === 0) {
				return source.slice(openBracketIndex, i + 1);
			}
		}
	}

	return null;
}

function formatBetaRscSalary(salaryObj: Record<string, unknown> | null): string | null {
	if (!salaryObj || salaryObj.displayMode === 'NO') return null;
	const min =
		typeof salaryObj.min === 'number' && Number.isFinite(salaryObj.min) ? salaryObj.min : null;
	const max =
		typeof salaryObj.max === 'number' && Number.isFinite(salaryObj.max) ? salaryObj.max : null;
	if (min === null && max === null) return null;

	const currency =
		typeof salaryObj.currency === 'string' && salaryObj.currency.trim()
			? salaryObj.currency.trim().toUpperCase()
			: 'CZK';
	const periodRaw =
		typeof salaryObj.period === 'string' ? salaryObj.period.trim().toUpperCase() : '';
	const periodSuffix =
		periodRaw === 'HOUR'
			? ' / hour'
			: periodRaw === 'DAY'
				? ' / day'
				: periodRaw === 'YEAR'
					? ' / year'
					: periodRaw === 'MONTH'
						? ' / month'
						: '';

	const rangeText =
		min !== null && max !== null && min !== max ? `${min} – ${max}` : String(min ?? max);
	return `${rangeText} ${currency}${periodSuffix}`;
}

/**
 * Extracts Next.js App Router RSC payload (`self.__next_f.push`) metadata from
 * `beta.jobs.cz` search pages using a bounded flight-stream scanner.
 */
function extractBetaSearchRscData($: cheerio.CheerioAPI, pageUrl: string): BetaRscSearchData {
	const rscStream = extractNextFlightStream($);
	if (!rscStream) {
		return {
			totalItems: null,
			items: [],
			itemsById: new Map(),
		};
	}

	const totalMatch = /"(?:totalItems|number_of_results)"\s*:\s*(\d{1,9})/.exec(rscStream);
	const totalItems = totalMatch ? Number.parseInt(totalMatch[1], 10) : null;

	const items: BetaRscSearchItem[] = [];
	const itemsById = new Map<string, BetaRscSearchItem>();
	const itemsMarker = '"currentPageItems":[';
	let searchFrom = 0;

	while (searchFrom < rscStream.length) {
		const markerIdx = rscStream.indexOf(itemsMarker, searchFrom);
		if (markerIdx === -1) break;
		const arrayStart = markerIdx + itemsMarker.length - 1;
		const rawArray = extractBalancedJsonArray(rscStream, arrayStart);
		searchFrom = arrayStart + 1;
		if (!rawArray) continue;

		let parsed: unknown;
		try {
			parsed = JSON.parse(rawArray) as unknown;
		} catch {
			continue;
		}
		if (!Array.isArray(parsed)) continue;

		for (const entry of parsed) {
			const rec = asRecord(entry);
			if (!rec) continue;

			const metadata = asRecord(rec.metadata);
			const advert = asRecord(rec.advert);
			const companyObj = asRecord(rec.company);
			const extended = asRecord(rec.extended);
			const deprecated = asRecord(rec.deprecated);

			const advertId = typeof metadata?.advertId === 'string' ? metadata.advertId.trim() : '';
			if (!advertId) continue;

			const rawRecId = deprecated?.recruitmentId;
			const recruitmentId =
				typeof rawRecId === 'number' && Number.isInteger(rawRecId) && rawRecId > 0
					? String(rawRecId)
					: typeof rawRecId === 'string' && /^\d{5,14}$/.test(rawRecId.trim())
						? rawRecId.trim()
						: null;

			const careerPage = asRecord(extended?.careerPage);
			const careerPageUrl =
				typeof careerPage?.url === 'string' ? resolveAbsoluteUrl(careerPage.url, pageUrl) : null;

			const publishedAt =
				typeof metadata?.publishedAt === 'string' ? cleanText(metadata.publishedAt) || null : null;
			const title = typeof advert?.title === 'string' ? cleanText(advert.title) || null : null;
			const rawLang = typeof advert?.language === 'string' ? advert.language.toLowerCase() : '';
			const language: ResolvedLanguage | null =
				rawLang === 'en' ? 'en' : rawLang === 'cs' ? 'cs' : null;
			const companyName =
				typeof companyObj?.publicName === 'string'
					? cleanText(companyObj.publicName) || null
					: null;

			const workLocation = asRecord(advert?.workLocation);
			const places = Array.isArray(workLocation?.places) ? workLocation.places : [];
			const locations: string[] = [];
			for (const place of places) {
				const placeRec = asRecord(place);
				if (!placeRec) continue;
				const rawLabel =
					typeof placeRec.label === 'string'
						? placeRec.label
						: typeof placeRec.city === 'string'
							? placeRec.city
							: '';
				if (rawLabel) {
					const cleaned = cleanText(rawLabel);
					if (cleaned && !locations.includes(cleaned)) locations.push(cleaned);
				}
			}

			const salaryRaw = formatBetaRscSalary(asRecord(advert?.salary));

			const jobTypeTags: string[] = [];
			const jobTypesObj = asRecord(advert?.jobTypes);
			if (jobTypesObj && Array.isArray(jobTypesObj.types)) {
				for (const jt of jobTypesObj.types) {
					if (typeof jt === 'string') {
						const mapped = BETA_RSC_JOB_TYPE_LABELS[jt] ?? jt;
						if (!jobTypeTags.includes(mapped)) jobTypeTags.push(mapped);
					}
				}
			}
			const locationType = typeof workLocation?.type === 'string' ? workLocation.type : '';
			if (locationType === 'REMOTE') {
				jobTypeTags.push('Remote');
			} else if (locationType === 'HYBRID') {
				jobTypeTags.push('Hybrid');
			} else if (locationType === 'WORK_MOSTLY_FROM_HOME') {
				jobTypeTags.push('Práce převážně z domova');
			} else if (locationType === 'PARTIAL_WORK_FROM_HOME') {
				jobTypeTags.push('Možnost práce z domova');
			}

			const item: BetaRscSearchItem = {
				advertId,
				recruitmentId,
				careerPageUrl,
				title,
				language,
				companyName,
				locations,
				salaryRaw,
				publishedAt,
				jobTypeTags,
			};
			items.push(item);
			itemsById.set(advertId, item);
			if (recruitmentId) itemsById.set(recruitmentId, item);
		}
	}

	return {
		totalItems: totalItems !== null && Number.isFinite(totalItems) ? totalItems : null,
		items,
		itemsById,
	};
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BETA_UUID_PATH_RE =
	/\/(?:nabidka|work|job)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const ORIGIN_UUID_PARAM_RE =
	/[?&]originJobAdUuid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const CAPYBARA_PD_ID_RE = /\/pd\/(\d{5,14})(?:[/?#]|$)/i;

function deriveJobIdFromUrl(url: string, fallbackAttr?: string): string {
	if (fallbackAttr) {
		const trimmed = fallbackAttr.trim().replace(/^advert-/i, '');
		if (/^\d+$/.test(trimmed) || UUID_RE.test(trimmed)) {
			return trimmed;
		}
	}
	const classified = classifyJobsCzUrl(url);
	if (classified.jobId) return classified.jobId;
	const betaPathMatch = BETA_UUID_PATH_RE.exec(url);
	if (betaPathMatch) return betaPathMatch[1];
	const originUuidMatch = ORIGIN_UUID_PARAM_RE.exec(url);
	if (originUuidMatch) return originUuidMatch[1];
	const pdMatch = CAPYBARA_PD_ID_RE.exec(url);
	if (pdMatch) return pdMatch[1];
	const numericMatch = /(\d{6,14})/.exec(url);
	if (numericMatch) return numericMatch[1];
	let hash = 0;
	for (let i = 0; i < url.length; i += 1) {
		hash = (hash * 31 + url.charCodeAt(i)) >>> 0;
	}
	return `ext-${hash.toString(16)}`;
}

const BONUS_OR_REFERRAL_RE =
	/(?:n[aá]borov[yý]\s*(?:p[rř][ií]sp[eě]vek|bonus)|odm[eě]n[auy]\s*za\s*doporu[cč]en[ií]|doporu[cč]en[ií]|referral(?:\s*bonus)?|sign[\s-]?on(?:\s*bonus)?|signing\s*bonus|\bbonus\b|\b1[34]\.\s*(?:plat|mzda)\b|\b1[34](?:th)?\s*(?:month\s*)?salary\b)/i;

const BODY_SALARY_EXCLUSION_RE =
	/(?:n[aá]borov|za\s*doporu[cč]en|za\s*n[aá]stup|referral|sign[\s-]?on|signing\s*bonus|\bbonus|stravenk|meal\s*(?:voucher|allowance|contribution)|cafeteri|kafeteri|flexipass|benefi|p[rř][ií]sp[eě]vek|penzijn|pension|rozpo[cč]et|budget|kur[sz]|course|ob[eě]d|doprav|smartphone|smart\s*phone|phone|telefon|laptop|notebook|multisport|slev[auy]|discount|every\s+\d+\s+years?|ka[zž]d[yýeé]\s+\d+\s+(?:rok|let))/i;

const BODY_SALARY_CONTEXT_RE =
	/(?:mzd[ay]|plat(?:ov[aá]\s*t[rř][ií]da)?|n[aá]stupn[ií]|hrub[aá]|salary|wage|compensation|pay\s*range|remuneration)/i;

function looksLikeSalaryText(text: string): boolean {
	if (BONUS_OR_REFERRAL_RE.test(text)) return false;
	return (
		/\d/.test(text) &&
		/(?:kč|kc|czk|eur|€|usd|\$|\bplat\b|\bmzd[ay]\b|\bsalary\b|\btis\.\s*kč|\btis\.)/i.test(text)
	);
}

const CATEGORY_SPLIT_RE = /\s+,\s+|,(?=\s+(?:[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]|is\/it:))/;

function splitCategoryText(raw: string): readonly string[] {
	// beta.jobs.cz renders Zařazení/Industry as all-lowercase comma-separated tokens
	const splitPattern = /^[^A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]+$/.test(raw) ? /\s*,\s*/ : CATEGORY_SPLIT_RE;
	const out: string[] = [];
	for (const part of raw.split(splitPattern)) {
		const trimmed = cleanText(part);
		if (trimmed && trimmed.length <= 80) out.push(trimmed);
	}
	return out;
}

function isIgnoredBenefitTag(text: string): boolean {
	const lower = text.trim().toLowerCase();
	return (
		!lower ||
		/^(?:nové|nove|new|tip|top|hot|urgent|snadná odpověď|snadna odpoved|easy apply|rychlá odpověď|rychla odpoved|odpovídá|odpovida)$/.test(
			lower,
		) ||
		/^(?:aktualizováno|aktualizovano|přidáno|pridano|končí|konci|ends|added|updated)\b/.test(lower)
	);
}

function extractSalaryFromBodyText(text: string): string | null {
	if (!text) return null;
	const slice = text.slice(0, 12_000);
	const pattern =
		/(?:(?:od|minim[aá]ln[eě]|from)\s+)?\d[\d\s.,]{0,12}(?:\s*(?:[-–—]|až|to)\s*\d[\d\s.,]{0,12})?\s*(?:kč|czk|eur|€|usd|\$|tis\.\s*kč)(?:\s*\/\s*(?:měs(?:íc|íčně)?|month|mo|hod(?:inu)?|hr|rok|year|den|day))?/giu;

	for (const match of slice.matchAll(pattern)) {
		const candidate = cleanText(match[0]);
		const index = match.index ?? 0;
		const contextBefore = slice.slice(Math.max(0, index - 120), index);
		const localWindow = slice.slice(Math.max(0, index - 80), index + match[0].length + 40);

		if (BODY_SALARY_EXCLUSION_RE.test(localWindow)) continue;
		if (!BODY_SALARY_CONTEXT_RE.test(contextBefore)) continue;

		const parsed = normalizeSalary(candidate);
		if (parsed.salaryMin === null) continue;
		if (
			parsed.salaryCurrency === 'CZK' &&
			parsed.salaryMin < 15_000 &&
			!(parsed.salaryPeriod === 'hour' && parsed.salaryMin >= 150)
		) {
			continue;
		}
		return candidate;
	}
	return null;
}

const CONTACT_ROLE_NOISE_RE =
	/\b(?:manager|specialist|recruiter|hr|talent|acquisition|director|lead|head|coordinator|consultant|partner|assistant|executive|officer|emea|cee)\b/i;

function sanitizeCapybaraContactParts(contactObj: {
	readonly titleBefore?: string | null;
	readonly firstName?: string | null;
	readonly middleName?: string | null;
	readonly surname?: string | null;
	readonly titleAfter?: string | null;
}): string[] {
	const cleanFirst = cleanText(contactObj.firstName).replace(/,+$/, '').trim();
	const rawMiddle = cleanText(contactObj.middleName);
	const cleanMiddle =
		rawMiddle &&
		!rawMiddle.includes(',') &&
		!CONTACT_ROLE_NOISE_RE.test(rawMiddle) &&
		rawMiddle.split(/\s+/).length <= 2
			? rawMiddle
			: '';

	return [
		cleanText(contactObj.titleBefore),
		cleanFirst,
		cleanMiddle,
		cleanText(contactObj.surname),
		cleanText(contactObj.titleAfter),
	].filter(Boolean);
}

function extractTitleAndEmployerSuffix(rawTitle: string): {
	readonly title: string;
	readonly employerHint: string | null;
} {
	const cleaned = cleanText(rawTitle);
	// Microsite titles like "Full-Stack Engineer - Vacancy detail | Thermo Fisher Scientific"
	const micrositeMatch = /^(.+?)\s*[-–—]\s*(?:Vacancy detail|Detail pozice)\s*\|\s*(.+)$/i.exec(
		cleaned,
	);
	if (micrositeMatch) {
		const employerCandidate = cleanText(micrositeMatch[2]);
		const genericBranding = /^(?:chci do |\.{2,}|kde jinde)/i.test(employerCandidate);
		return {
			title: cleanText(micrositeMatch[1]),
			employerHint: genericBranding ? null : employerCandidate,
		};
	}
	return { title: cleaned, employerHint: null };
}

function parsePositiveCount(text: string): number | null {
	const match = /(\d{1,3}(?:[\s\u00a0]\d{3}){0,2}|\d{1,7})/.exec(text);
	if (!match?.[1]) return null;
	const num = Number.parseInt(match[1].replace(/[\s\u00a0]/g, ''), 10);
	return Number.isFinite(num) ? num : null;
}

function isUnlistedSalaryText(text: string): boolean {
	return /^(?:plat\s+neuveden|mzda\s+neuvedena|salary\s+not\s+specified|not\s+specified|neuvedeno)$/i.test(
		text.trim(),
	);
}

function extractLiValueWithoutHiddenLabel(
	li: ReturnType<cheerio.CheerioAPI>,
	rawLabel: string,
): string {
	const fullText = cleanText(li.text());
	if (rawLabel && fullText.startsWith(rawLabel)) {
		return cleanText(fullText.slice(rawLabel.length));
	}
	return cleanText(li.clone().find('.accessibility-hidden, .sr-only').remove().end().text());
}

export function extractSearchPage(
	html: string,
	pageUrl: string,
	preloadedDom?: cheerio.CheerioAPI,
): SearchPageExtraction {
	const $ = preloadedDom ?? cheerio.load(html);
	const htmlLang = ($('html').attr('lang') ?? '').toLowerCase();
	const classifiedPage = classifyJobsCzUrl(pageUrl);
	const languageMutation: ResolvedLanguage =
		htmlLang.startsWith('en') || classifiedPage.languageMutation === 'en' ? 'en' : 'cs';

	const rsc = extractBetaSearchRscData($, pageUrl);
	const cards: SearchCardSummary[] = [];
	const seenIds = new Set<string>();

	const cardSelectors = [
		'article.SearchResultCard',
		'[data-test="search-result-card"]',
		'article[data-job-id]',
		'article[id^="advert-"]',
		'article[class*="_JobCard"]',
		'article[class*="SearchResultsItem"]',
	].join(', ');

	$(cardSelectors).each((_idx, el) => {
		const card = $(el);
		const linkEl = card
			.find(
				'a.SearchResultCard__titleLink, a[data-testid="advert-link"], a[data-link="jd-detail"], a[href*="/rpd/"], a[href*="/fp/"], a[href*="/nabidka/"], a[href*="/en/work/"], a[href*="/job/"], a[href*="/pd/"], h2 a, h3 a',
			)
			.first();
		const detailUrl = resolveAbsoluteUrl(linkEl.attr('href'), pageUrl);
		if (!detailUrl) return;

		const rawCardId = card.attr('id') ?? '';
		const advertUuidAttr = rawCardId.startsWith('advert-')
			? rawCardId.slice('advert-'.length)
			: undefined;
		const attrJobId =
			linkEl.attr('data-jobad-id') ??
			linkEl.attr('data-jobad-recruitment-process-id') ??
			card.attr('data-job-id') ??
			advertUuidAttr;
		const jobId = deriveJobIdFromUrl(detailUrl, attrJobId);
		if (seenIds.has(jobId)) return;
		seenIds.add(jobId);

		const rscItem = rsc.itemsById.get(jobId);

		const title =
			cleanText(linkEl.text()) ||
			cleanText(card.find('h2, h3').first().attr('data-test-ad-title')) ||
			cleanText(card.find('h2, h3').first().text()) ||
			rscItem?.title ||
			'';
		if (!title) return;

		// Employer name: explicit selector -> classic footerItem -> beta labeled <li> -> logo alt -> RSC
		let company = cleanText(
			card
				.find(
					'[data-test="serp-employer-name"], .SearchResultCard__footerItem--employer, .SearchResultCard__company',
				)
				.first()
				.text(),
		);
		if (!company) {
			card.find('.SearchResultCard__footerItem').each((_fIdx, fEl) => {
				if (company) return;
				const item = $(fEl);
				const dt = item.attr('data-test') ?? '';
				if (dt === 'serp-locality' || dt === 'serp-atmoskop') return;
				if (item.find('[data-test="serp-atmoskop"]').length > 0) return;
				const text = cleanText(item.text());
				if (text && !/atmoskop|hodnocení|ratings/i.test(text)) {
					company = text;
				}
			});
		}

		let location = cleanText(
			card
				.find(
					'[data-test="serp-locality"], .SearchResultCard__footerItem--locality, .SearchResultCard__location',
				)
				.first()
				.text(),
		);

		let salaryRaw =
			cleanText(card.find('[data-test="serp-salary"], .SearchResultCard__salary').first().text()) ||
			null;

		const tags: string[] = [];
		const pushTag = (tagText: string) => {
			if (tagText && tagText.length <= 80 && !tags.includes(tagText)) {
				tags.push(tagText);
			}
		};

		const cardClass = card.attr('class') ?? '';
		const isBetaCard =
			rawCardId.startsWith('advert-') ||
			cardClass.includes('_JobCard') ||
			cardClass.includes('SearchResultsItem') ||
			card.find('a[data-testid="advert-link"]').length > 0;

		if (isBetaCard) {
			card.find('ul li:not(.SearchResultCard__footerItem)').each((_lIdx, lEl) => {
				const li = $(lEl);
				const rawHidden = cleanText(li.find('.accessibility-hidden, .sr-only').first().text());
				if (rawHidden) {
					const label = rawHidden.replace(/:$/, '').toLowerCase();
					const value = extractLiValueWithoutHiddenLabel(li, rawHidden);
					if (!value) return;
					if (/^(?:lokalita|location)$/.test(label)) {
						if (!location) location = value;
						return;
					}
					if (
						/^(?:název firmy|nazev firmy|společnost|spolecnost|firma|company name|company|employer)$/.test(
							label,
						)
					) {
						if (!company) company = value;
						return;
					}
					if (/^(?:plat|mzda|salary)$/.test(label)) {
						if (!salaryRaw && !isUnlistedSalaryText(value)) salaryRaw = value;
						return;
					}
					if (/^(?:typ úvazku|typ uvazku|employment type)$/.test(label)) {
						pushTag(value);
					}
					return;
				}

				const text = cleanText(li.text());
				if (!text || /atmoskop|hodnocení|hodnoceni|ratings?\s+on/i.test(text)) return;
				if (!salaryRaw && looksLikeSalaryText(text)) {
					salaryRaw = text;
				} else if (!looksLikeSalaryText(text)) {
					pushTag(text);
				}
			});
		}

		card.find('.SearchResultCard__body .Tag, .Tag--success, .Tag--neutral').each((_tIdx, tEl) => {
			const tagEl = $(tEl);
			const rawHidden = cleanText(tagEl.find('.accessibility-hidden, .sr-only').first().text());
			const tagText = rawHidden
				? extractLiValueWithoutHiddenLabel(tagEl, rawHidden)
				: cleanText(tagEl.text());
			if (!tagText) return;
			if (!salaryRaw && looksLikeSalaryText(tagText)) {
				salaryRaw = tagText;
			} else if (!looksLikeSalaryText(tagText)) {
				pushTag(tagText);
			}
		});

		if (!company) {
			company = cleanText(
				card
					.find('.SearchResultCard__logo img, .PartnerLogo img, [class*="Logo"] img')
					.first()
					.attr('alt'),
			);
		}
		if (!company && rscItem?.companyName) {
			company = rscItem.companyName;
		}
		if (!company) company = 'Unknown Employer';

		if (!location && rscItem && rscItem.locations.length > 0) {
			location = rscItem.locations.join(' / ');
		}
		if (!location) location = 'Czech Republic';

		if (!salaryRaw && rscItem?.salaryRaw) {
			salaryRaw = rscItem.salaryRaw;
		}

		const domPublished = cleanText(
			card
				.find(
					'[data-test="serp-published"], .SearchResultCard__status, [class*="StatusNote"], time',
				)
				.first()
				.text(),
		);
		const publishedRelativeRaw = rscItem?.publishedAt ?? (domPublished || null);

		cards.push({
			jobId,
			title,
			company,
			location,
			detailUrl,
			salaryRaw,
			publishedRelativeRaw,
			languageMutation,
			tags,
		});
	});

	// Fallback: synthesize search cards from Next.js RSC payload when DOM renders no cards
	if (cards.length === 0 && rsc.items.length > 0) {
		for (const item of rsc.items) {
			if (!item.title) continue;
			const itemLang = item.language ?? languageMutation;
			const fallbackHref =
				itemLang === 'en' ? `/en/work/${item.advertId}/` : `/nabidka/${item.advertId}/`;
			const detailUrl = item.recruitmentId
				? `https://www.jobs.cz/rpd/${item.recruitmentId}/`
				: (item.careerPageUrl ?? resolveAbsoluteUrl(fallbackHref, pageUrl));
			if (!detailUrl) continue;
			const jobId = item.recruitmentId ?? item.advertId ?? deriveJobIdFromUrl(detailUrl);
			if (seenIds.has(jobId)) continue;
			seenIds.add(jobId);
			cards.push({
				jobId,
				title: item.title,
				company: item.companyName ?? 'Unknown Employer',
				location: item.locations.join(' / ') || 'Czech Republic',
				detailUrl,
				salaryRaw: item.salaryRaw,
				publishedRelativeRaw: item.publishedAt,
				languageMutation: itemLang,
				tags: [...item.jobTypeTags],
			});
		}
	}

	const nextHref = $(
		'a[rel="next"], a.Pagination__button--next, a.Pagination__link--next, [data-test="pagination-next"], a[data-testid="pagination-next"]',
	)
		.first()
		.attr('href');
	const nextPageUrl = resolveAbsoluteUrl(nextHref, pageUrl);

	const explicitCountText = cleanText(
		$('[data-test="serp-count"], .SearchHeader__count').first().text(),
	);
	let totalCountHint = parsePositiveCount(explicitCountText);
	if (totalCountHint === null && rsc.totalItems !== null) {
		totalCountHint = rsc.totalItems;
	}
	if (totalCountHint === null) {
		const bodyText = cleanText($('main, body').first().text().slice(0, 8000));
		const betaCountMatch =
			/(?:našli jsme|we found|found)\s+(\d{1,3}(?:[\s\u00a0]\d{3}){0,2}|\d{1,7})\s+(?:nabídek|nabídky|nabídku|jobs?|offers?)/i.exec(
				bodyText,
			);
		if (betaCountMatch?.[1]) {
			totalCountHint = parsePositiveCount(betaCountMatch[1]);
		}
	}
	if (totalCountHint === null) {
		totalCountHint = parsePositiveCount(cleanText($('h1').first().text()));
	}

	return {
		languageMutation,
		cards,
		nextPageUrl,
		totalCountHint,
	};
}

function parseJsonLdBundle($: cheerio.CheerioAPI): JsonLdBundle {
	let jobPosting: JsonLdJobPosting | null = null;
	let organization: JsonLdOrganization | null = null;
	const breadcrumbs: string[] = [];

	$('script[type="application/ld+json"]').each((_idx, el) => {
		const rawJson = $(el).text().trim();
		if (!rawJson) return;
		try {
			const parsed: unknown = JSON.parse(rawJson);
			const candidates = Array.isArray(parsed)
				? parsed
				: typeof parsed === 'object' && parsed !== null && '@graph' in parsed
					? ((parsed as { '@graph'?: unknown[] })['@graph'] ?? [])
					: [parsed];

			for (const node of candidates) {
				if (!node || typeof node !== 'object') continue;
				const record = node as Record<string, unknown>;
				const rawType = record['@type'];
				const types = Array.isArray(rawType) ? rawType : [rawType];

				if (!jobPosting && types.includes('JobPosting')) {
					jobPosting = node as JsonLdJobPosting;
				} else if (!organization && types.includes('Organization')) {
					organization = node as JsonLdOrganization;
				} else if (types.includes('BreadcrumbList') && Array.isArray(record.itemListElement)) {
					for (const item of record.itemListElement as Array<Record<string, unknown>>) {
						const name = typeof item?.name === 'string' ? cleanText(item.name) : '';
						if (name) breadcrumbs.push(name);
					}
				}
			}
		} catch {
			// Ignore malformed JSON-LD blocks gracefully
		}
	});

	return { jobPosting, organization, breadcrumbs };
}

function parseCoordinate(raw: number | string | null | undefined): number | null {
	if (raw === undefined || raw === null) return null;
	const num = typeof raw === 'number' ? raw : Number.parseFloat(raw);
	return Number.isFinite(num) ? num : null;
}

function formatJsonLdSalary(baseSalary: JsonLdJobPosting['baseSalary']): string | null {
	if (!baseSalary?.value) return null;
	const currency = baseSalary.currency ?? 'CZK';
	const unit = baseSalary.value.unitText ?? 'MONTH';
	const min = baseSalary.value.minValue ?? baseSalary.value.value;
	const max = baseSalary.value.maxValue ?? baseSalary.value.value;
	if (min === undefined && max === undefined) return null;
	const periodLabel =
		unit.toUpperCase() === 'HOUR'
			? 'hour'
			: unit.toUpperCase() === 'DAY'
				? 'day'
				: unit.toUpperCase() === 'YEAR'
					? 'year'
					: 'month';
	if (min !== undefined && max !== undefined && String(min) !== String(max)) {
		return `${min} - ${max} ${currency} / ${periodLabel}`;
	}
	return `${min ?? max} ${currency} / ${periodLabel}`;
}

interface ParsedInfoItems {
	readonly company: string | null;
	readonly companyHref: string | null;
	readonly location: string | null;
	readonly salary: string | null;
	readonly education: string | null;
	readonly languages: readonly string[];
	readonly categories: readonly string[];
	readonly employment: readonly string[];
}

function parseStructuredInfoItems($: cheerio.CheerioAPI): ParsedInfoItems {
	let company: string | null = null;
	let companyHref: string | null = null;
	let location: string | null = null;
	let salary: string | null = null;
	let education: string | null = null;
	const languages: string[] = [];
	const categories: string[] = [];
	const employment: string[] = [];

	const processPair = (rawLabel: string, rawValue: string, href?: string) => {
		const label = cleanText(rawLabel).replace(/:$/, '').toLowerCase();
		const value = cleanText(rawValue);
		if (!label || !value) return;

		if (/^(?:společnost|spolecnost|firma|employer|company)$/.test(label)) {
			// Strip trailing "Zjistit více o firmě" / "(zaměstnavatel)" / "(personální agentura)" on beta.jobs.cz
			const cleanedCompany = value
				.replace(/\s*(?:Zjistit více o\s*firmě|Learn more about the company)\s*$/i, '')
				.replace(
					/\s*\((?:zaměstnavatel|personální\s+agentura|agentura|employer|recruitment\s+agency|agency)\)\s*$/i,
					'',
				)
				.trim();
			if (cleanedCompany && !company) {
				company = cleanedCompany;
				if (href) companyHref = href;
			}
			return;
		}
		if (
			/^(?:místo pracoviště|misto pracoviste|lokalita|work\s*location|location|workplace)$/.test(
				label,
			)
		) {
			const cleanedLoc = value
				.split(/\s*(?:Ukázat na\s*mapě|Show on map)\s*/i)
				.map((part) => part.trim())
				.filter(Boolean)
				.join(' / ');
			if (cleanedLoc && !location) location = cleanedLoc;
			return;
		}
		if (/^(?:mzda|plat|salary|odměna)$/.test(label)) {
			if (!salary && !isUnlistedSalaryText(value)) salary = value;
			return;
		}
		if (
			/^(?:požadované vzdělání|pozadovane vzdelani|vzdělání|vzdelani|required education|education)$/.test(
				label,
			)
		) {
			if (!education) education = value;
			return;
		}
		if (
			/^(?:požadované jazyky|pozadovane jazyky|jazyky|required languages|languages)$/.test(label)
		) {
			languages.push(value);
			return;
		}
		if (
			/^(?:zařazeno|zarazeno|zařazení|zarazeni|listed in|obor|field|category|industry)$/.test(label)
		) {
			categories.push(...splitCategoryText(value));
			return;
		}
		if (
			/^(?:typ pracovního poměru|typ pracovniho pomeru|pracovní poměr|pracovni pomer|typ smluvního vztahu|typ smluvniho vztahu|smluvní vztah|smluvni vztah|employment form|employment contract|employment type|employment relationship|contractual relationship|contract type)$/.test(
				label,
			)
		) {
			employment.push(value);
		}
	};

	// Classic www.jobs.cz (/rpd/ and /fp/) [data-test="jd-info-item"] (avoid expensive DOM clone)
	$('[data-test="jd-info-item"]').each((_idx, el) => {
		const item = $(el);
		const label = item.find('.accessibility-hidden, .sr-only').first().text();
		const valueParagraph = item.find('p').first();
		const value =
			valueParagraph.length > 0 ? valueParagraph.text() : item.text().replace(label, '');
		const href = item.find('a[href]').first().attr('href');
		processPair(label, value, href);
	});

	// Beta jobs.cz (/nabidka/) BasicInformationItem
	$('[class*="BasicInformationItem"]').each((_idx, el) => {
		const item = $(el);
		const cls = item.attr('class') ?? '';
		if (cls.includes('__')) return;
		const label = item.find('[class*="__label"]').first().text();
		const valueEl = item.find('[class*="__value"]').first();
		const value = valueEl.text();
		const href = valueEl.find('a[href]').first().attr('href');
		processPair(label, value, href);
	});

	return {
		company,
		companyHref,
		location,
		salary,
		education,
		languages,
		categories,
		employment,
	};
}

function extractDataLayerHints(html: string): {
	readonly brand: string | null;
	readonly categories: readonly string[];
} {
	const brandMatch = /"brand"\s*:\s*"([^"]{2,120})"/.exec(html);
	let brand: string | null = null;
	if (brandMatch?.[1]) {
		// Jobs.cz dataLayer appends numeric company ID, e.g. "symbity s.r.o. 1703051933"
		brand = cleanText(brandMatch[1].replace(/\s+\d{5,12}$/, ''));
	}
	const catMatch = /"category"\s*:\s*"([^"]{2,240})"/.exec(html);
	const categories: string[] = [];
	if (catMatch?.[1]) {
		// Jobs.cz encodes literal "/" inside names as "*" (e.g. "IS*IT: ...") and separates sections with "\/".
		// Split sections BEFORE restoring "*" -> "/" so "IS/IT" is never split into "IS" and "IT".
		const sections = catMatch[1].replace(/\\\//g, '/').split('/');
		for (const segment of sections) {
			if (segment === 'JD' || segment === 'FP') continue;
			for (const sub of segment.split(/-(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/)) {
				const c = cleanText(sub.replace(/\*/g, '/'));
				if (c && c.length <= 80) categories.push(c);
			}
		}
	}
	return { brand, categories };
}

function isIgnoredCategoryName(name: string): boolean {
	const lower = name.toLowerCase();
	return (
		!lower ||
		lower === 'jobs.cz' ||
		lower === 'práce' ||
		lower === 'nabídky práce' ||
		lower === 'detail nabídky' ||
		lower === 'jobs' ||
		lower === 'job offers' ||
		lower === 'home'
	);
}

export function extractJobDetail(
	html: string,
	pageUrl: string,
	options: {
		readonly cardFallback?: Partial<SearchCardSummary>;
		readonly extractContacts?: boolean;
		readonly nowMs?: number;
		readonly preloadedDom?: cheerio.CheerioAPI;
	} = {},
): JobDetailDraft {
	const $ = options.preloadedDom ?? cheerio.load(html);
	const nowMs = options.nowMs ?? Date.now();
	const isOnJobsCz = isJobsCzHost(pageUrl);
	const isSubdomainMicrosite = isJobsCzBrandedSubdomain(pageUrl);
	const htmlLang = ($('html').attr('lang') ?? '').toLowerCase();
	const classified = classifyJobsCzUrl(pageUrl);
	const languageMutation: ResolvedLanguage =
		htmlLang.startsWith('en') || classified.languageMutation === 'en'
			? 'en'
			: (options.cardFallback?.languageMutation ?? 'cs');

	// Tier 1: JSON-LD JobPosting + sibling Organization + BreadcrumbList
	const jsonLdBundle = parseJsonLdBundle($);
	const jsonLd = jsonLdBundle.jobPosting;

	// Tier 2/3: Structured info items (classic www.jobs.cz jd-info-item & beta.jobs.cz BasicInformationItem)
	const infoItems = parseStructuredInfoItems($);
	const dataLayer = isOnJobsCz ? extractDataLayerHints(html) : { brand: null, categories: [] };

	// Detect template tier
	const isFpProfile = isOnJobsCz && /\/fp\/[^/]+\/\d+/i.test(pageUrl);
	const isBrandedMicrosite =
		isOnJobsCz &&
		(isSubdomainMicrosite ||
			isFpProfile ||
			$('[data-template="branded-microsite"], .BrandMicrosite, .CustomTemplate').length > 0 ||
			$('meta[name="jobs:template"]').attr('content') === 'branded-microsite');

	let sourceTemplate: SourceTemplate;
	if (!isOnJobsCz) {
		sourceTemplate = 'external-ats';
	} else if (jsonLd) {
		sourceTemplate = 'json-ld';
	} else if (isBrandedMicrosite) {
		sourceTemplate = 'branded-microsite';
	} else {
		sourceTemplate = 'jobs-standard';
	}

	const canonicalHref = $('link[rel="canonical"]').attr('href');
	const canonicalUrl = resolveAbsoluteUrl(canonicalHref, pageUrl) ?? stripTrackingParams(pageUrl);
	const jobId = options.cardFallback?.jobId ?? deriveJobIdFromUrl(canonicalUrl);

	// Title across all 4 tiers
	const rawTitleCandidate =
		cleanText(jsonLd?.title) ||
		cleanText($('h1[data-test="jd-title"], h1.JobDetail__title, h1').first().text()) ||
		cleanText($('meta[property="og:title"]').attr('content')) ||
		cleanText($('title').first().text()) ||
		options.cardFallback?.title ||
		'Untitled Position';
	const { title: parsedTitle, employerHint: titleEmployerHint } =
		extractTitleAndEmployerSuffix(rawTitleCandidate);
	const title = parsedTitle || options.cardFallback?.title || 'Untitled Position';

	// Company
	const fallbackCompany =
		options.cardFallback?.company && options.cardFallback.company !== 'Unknown Employer'
			? options.cardFallback.company
			: null;
	const company =
		cleanText(jsonLd?.hiringOrganization?.name) ||
		cleanText(jsonLdBundle.organization?.name) ||
		infoItems.company ||
		cleanText(
			$(
				'[data-test="jd-employer-name"], .JobDetail__company, .BrandMicrosite__company, [itemprop="hiringOrganization"]',
			)
				.first()
				.text(),
		) ||
		dataLayer.brand ||
		fallbackCompany ||
		titleEmployerHint ||
		'Unknown Employer';

	const companyUrl =
		sanitizeExternalUrl(jsonLd?.hiringOrganization?.sameAs) ??
		sanitizeExternalUrl(jsonLdBundle.organization?.sameAs ?? jsonLdBundle.organization?.url) ??
		resolveAbsoluteUrl(
			infoItems.companyHref ??
				$(
					'[data-test="jd-employer-link"], a.JobDetail__companyLink, [class*="CompanyProfileHeader"] a[href*="/fp/"], a[href*="/firma/"], a[href*="/en/company-profile/"]',
				)
					.first()
					.attr('href'),
			pageUrl,
		);

	// Location & Geo (support jobLocation as single Place OR array of Place)
	const primaryPlace: JsonLdPlace | undefined = Array.isArray(jsonLd?.jobLocation)
		? jsonLd?.jobLocation[0]
		: (jsonLd?.jobLocation as JsonLdPlace | undefined);

	const jdLocations: string[] = [];
	$('[data-test="jd-info-location"]').each((_idx, el) => {
		const loc = cleanText($(el).text());
		if (loc && !jdLocations.includes(loc)) jdLocations.push(loc);
	});

	const jsonLdAddressParts = [
		cleanText(primaryPlace?.address?.streetAddress),
		cleanText(primaryPlace?.address?.addressLocality),
	].filter(Boolean);
	const jsonLdLocation = jsonLdAddressParts.length > 0 ? jsonLdAddressParts.join(', ') : '';

	const location =
		(jdLocations.length > 0 ? jdLocations.join(' / ') : '') ||
		infoItems.location ||
		jsonLdLocation ||
		cleanText(
			$('[data-test="jd-locality"], .JobDetail__location, [itemprop="addressLocality"]')
				.first()
				.text(),
		) ||
		options.cardFallback?.location ||
		'Czech Republic';

	const localityRegion =
		cleanText(primaryPlace?.address?.addressRegion) ||
		cleanText($('[data-test="jd-region"]').first().text()) ||
		null;

	const latitude =
		parseCoordinate(primaryPlace?.geo?.latitude) ??
		parseCoordinate($('[data-lat]').first().attr('data-lat'));
	const longitude =
		parseCoordinate(primaryPlace?.geo?.longitude) ??
		parseCoordinate(
			$('[data-lng], [data-lon]').first().attr('data-lng') ??
				$('[data-lon]').first().attr('data-lon'),
		);

	// Description text (safely stripped of script/style tags & modals)
	let descriptionText = '';
	if (jsonLd?.description) {
		const desc$ = cheerio.load(jsonLd.description);
		descriptionText = extractReadableHtmlText(desc$);
	}
	if (descriptionText.length < 40) {
		const descContainer = $(
			'[data-test="jd-body-richtext"], [data-test="jd-description"], [class*="RichContent"], .JobDetail__description, .BrandMicrosite__content, main article, main',
		)
			.first()
			.clone();
		descContainer
			.find('script, style, nav, footer, [data-test*="modal"], .accessibility-hidden, .sr-only')
			.remove();
		const domDesc = extractReadableHtmlText($, descContainer)
			.replace(/^(?:Pracovní nabídka|Job offer)\s*/i, '')
			.trim();
		if (domDesc.length > descriptionText.length) {
			descriptionText = domDesc;
		}
	}
	if (descriptionText.length < 40) {
		const metaDesc = decodeResidualHtmlEntities(
			cleanText($('meta[property="og:description"]').attr('content')) ||
				cleanText($('meta[name="description"]').attr('content')),
		);
		if (metaDesc.length > descriptionText.length) {
			descriptionText = metaDesc;
		}
	}

	// Benefits (note: classic Jobs.cz uses data-test="jd-benefits" on EACH item)
	const benefitSet = new Set<string>();
	if (jsonLd?.jobBenefits) {
		const list =
			typeof jsonLd.jobBenefits === 'string'
				? jsonLd.jobBenefits.split(/[,;\n]+/)
				: jsonLd.jobBenefits;
		for (const item of list) {
			const clean = cleanText(item);
			if (clean) benefitSet.add(clean);
		}
	}
	$(
		'[data-test="jd-benefits"], [data-test="jd-benefit"], [data-testid^="benefit-item-"], .JobDetail__benefits li, .BenefitList li, [class*="Benefit"] .Tag',
	).each((_idx, el) => {
		const clean = cleanText($(el).text());
		if (clean && clean.length <= 80 && !looksLikeSalaryText(clean)) {
			benefitSet.add(clean);
		}
	});
	// Beta jobs.cz renders benefits as .Tag elements (filter out status/date badges like "Nové")
	if (benefitSet.size === 0 && isOnJobsCz) {
		$('.Tag').each((_idx, el) => {
			const clean = cleanText($(el).text());
			if (
				clean &&
				clean.length >= 3 &&
				clean.length <= 80 &&
				!looksLikeSalaryText(clean) &&
				!isIgnoredBenefitTag(clean)
			) {
				benefitSet.add(clean);
			}
		});
	}

	// Categories (prefer structured dataLayer.category when present; fall back to DOM infoItems & JSON-LD occupationalCategory)
	const categorySet = new Set<string>();
	const jsonLdCategories: string[] = [];
	if (jsonLd?.occupationalCategory) {
		const rawCats =
			typeof jsonLd.occupationalCategory === 'string'
				? [jsonLd.occupationalCategory]
				: jsonLd.occupationalCategory;
		for (const raw of rawCats) {
			jsonLdCategories.push(...splitCategoryText(raw));
		}
	}
	const primaryCategories =
		dataLayer.categories.length > 0
			? dataLayer.categories
			: infoItems.categories.length > 0
				? infoItems.categories
				: jsonLdCategories;
	for (const cat of [...primaryCategories, ...jsonLdBundle.breadcrumbs]) {
		const clean = cleanText(cat);
		if (!isIgnoredCategoryName(clean) && clean.length <= 80) {
			categorySet.add(clean);
		}
	}
	$(
		'[data-test="jd-breadcrumbs"] a, [data-test="jd-category"], .JobDetail__categories a, .Breadcrumb a',
	).each((_idx, el) => {
		const clean = cleanText($(el).text());
		if (!isIgnoredCategoryName(clean) && clean.length <= 80) {
			categorySet.add(clean);
		}
	});

	// Salary (only accept title as salary hint when it actually parses to a numeric salary)
	const titleSalaryHint =
		looksLikeSalaryText(title) && normalizeSalary(title).salaryMin !== null ? title : null;
	const domSalaryText = cleanText(
		$(
			'[data-test="jd-salary"], [class*="Salary"]:not([class*="--disabled"]), .JobDetail__salary, .SalaryBadge',
		)
			.first()
			.text(),
	);
	const validDomSalary =
		domSalaryText && !isUnlistedSalaryText(domSalaryText) ? domSalaryText : null;
	const salaryRaw =
		formatJsonLdSalary(jsonLd?.baseSalary) ||
		validDomSalary ||
		infoItems.salary ||
		options.cardFallback?.salaryRaw ||
		titleSalaryHint ||
		extractSalaryFromBodyText(descriptionText) ||
		null;

	// Work mode & employment types (include full description so bottom "Co nabízíme" is captured)
	const workModeSignals = [
		jsonLd?.jobLocationType ?? '',
		cleanText($('[data-test="jd-work-mode"], .JobDetail__workMode').text()),
		Array.from(benefitSet).join(' '),
		(options.cardFallback?.tags ?? []).join(' '),
		title,
		descriptionText.slice(0, 6000),
	].join(' ');
	const workMode = normalizeWorkMode(workModeSignals);

	const rawEmployment: string[] = [...infoItems.employment];
	if (jsonLd?.employmentType) {
		if (typeof jsonLd.employmentType === 'string') {
			rawEmployment.push(jsonLd.employmentType);
		} else {
			rawEmployment.push(...jsonLd.employmentType);
		}
	}
	$('[data-test="jd-employment-type"], .JobDetail__contract').each((_idx, el) => {
		rawEmployment.push(cleanText($(el).text()));
	});
	rawEmployment.push(title, descriptionText.slice(0, 800));
	const employmentTypes = normalizeEmploymentTypes(rawEmployment);

	// Education & Languages
	const rawEducation =
		(typeof jsonLd?.educationRequirements === 'string'
			? jsonLd.educationRequirements
			: jsonLd?.educationRequirements?.credentialCategory) ||
		infoItems.education ||
		cleanText($('[data-test="jd-education"]').first().text()) ||
		null;
	const requiredEducation = normalizeEducationLevel(rawEducation);

	const explicitLangs: string[] = [...infoItems.languages];
	$('[data-test="jd-language"], .JobDetail__languages li').each((_idx, el) => {
		explicitLangs.push(cleanText($(el).text()));
	});
	const requiredLanguages = extractLanguages(descriptionText, explicitLangs);

	// Dates (distinguish publishedAt vs expiry hints like "Končí zítra")
	const publishedRelativeRaw =
		cleanText($('[data-test="jd-published"], .JobDetail__published, time').first().text()) ||
		options.cardFallback?.publishedRelativeRaw ||
		null;
	const publishedAt =
		normalizePublishedDate(jsonLd?.datePosted, nowMs) ??
		normalizePublishedDate($('time[datetime]').first().attr('datetime'), nowMs) ??
		normalizePublishedDate(publishedRelativeRaw, nowMs);
	const updatedAt =
		normalizeUpdatedDate(jsonLd?.dateModified, nowMs) ??
		normalizeUpdatedDate(publishedRelativeRaw, nowMs);
	const validThrough =
		normalizeExpiryDate(jsonLd?.validThrough, nowMs) ??
		normalizeExpiryDate(publishedRelativeRaw, nowMs);

	// External ATS & Apply links
	const externalAtsHref = $(
		'a[data-test="jd-external-ats"], a[data-external-ats="true"], a.JobDetail__externalApply',
	)
		.first()
		.attr('href');
	const externalAtsUrl = resolveAbsoluteUrl(externalAtsHref, pageUrl);

	const applyHref = $(
		'a[data-test="jd-reply-button-top"], a[data-test="jd-reply-button-down"], a[data-test="jd-apply"], a[data-testid="reply-button"], a.JobDetail__applyButton, a[href*="/odpovedni-formular/"], a[href*="/en/application-form/"]',
	)
		.first()
		.attr('href');
	const applyUrl = resolveAbsoluteUrl(applyHref, pageUrl) ?? externalAtsUrl ?? canonicalUrl;

	// Recruiter Contacts (extract explicit contact name, jd-contact-phone, tel:, and mailto: links)
	const recruiterBlockText = cleanText(
		$(
			'[data-test="jd-recruiter"], [data-test="jd-contact-company"], [data-test="jd-contact-phone"], .JobDetail__contact, .RecruiterCard',
		).text(),
	);
	const explicitContactName =
		cleanText(
			$('[data-test="jd-recruiter-name"], [data-test="jd-contact-company"], .RecruiterCard__name')
				.first()
				.text(),
		) || null;

	const explicitPhones: string[] = [];
	$('[data-test="jd-contact-phone"]').each((_idx, el) => {
		const phone = cleanText($(el).text());
		if (phone) explicitPhones.push(phone);
	});
	$('a[href^="tel:"]').each((_idx, el) => {
		const href = $(el).attr('href');
		if (href) explicitPhones.push(href);
	});

	const explicitEmails: string[] = [];
	$('a[href^="mailto:"]').each((_idx, el) => {
		const href = $(el).attr('href');
		if (href) explicitEmails.push(href);
	});

	const contacts =
		options.extractContacts === false
			? { contactName: null, contactEmails: [], contactPhones: [] }
			: extractRecruiterContacts(
					`${recruiterBlockText}\n${descriptionText}`,
					explicitContactName,
					explicitPhones,
					explicitEmails,
				);

	return {
		jobId,
		url: pageUrl,
		canonicalUrl,
		applyUrl,
		languageMutation,
		sourceTemplate,
		isExternalAts: !isOnJobsCz,
		title,
		company,
		companyUrl,
		location,
		localityRegion,
		latitude,
		longitude,
		workMode,
		employmentTypes,
		categories: Array.from(categorySet),
		salaryRaw,
		benefits: Array.from(benefitSet),
		requiredEducation,
		requiredLanguages,
		descriptionText,
		contactName: contacts.contactName,
		contactEmails: contacts.contactEmails,
		contactPhones: contacts.contactPhones,
		publishedAt,
		updatedAt,
		publishedRelativeRaw,
		validThrough,
		externalAtsUrl,
	};
}

/**
 * Maps a structured Alma Career / Capybara GraphQL jobAd payload (from *.jobs.cz
 * branded career microsites) into a full JobDetailDraft.
 */
export function extractCapybaraJobDetail(
	jobAd: CapybaraJobAdPayload,
	pageUrl: string,
	options: {
		readonly cardFallback?: Partial<SearchCardSummary>;
		readonly extractContacts?: boolean;
		readonly replyPath?: string;
		readonly nowMs?: number;
	} = {},
): JobDetailDraft {
	const nowMs = options.nowMs ?? Date.now();
	const canonicalUrl = stripTrackingParams(pageUrl);
	const jobId = options.cardFallback?.jobId ?? jobAd.id ?? deriveJobIdFromUrl(canonicalUrl);

	const langIso = (jobAd.languageIso ?? '').toLowerCase();
	const languageMutation: ResolvedLanguage = langIso.startsWith('en')
		? 'en'
		: langIso.startsWith('cs')
			? 'cs'
			: (options.cardFallback?.languageMutation ?? classifyJobsCzUrl(pageUrl).languageMutation);

	const title = cleanText(jobAd.title) || options.cardFallback?.title || 'Untitled Position';
	const company =
		cleanText(jobAd.employer?.companyName) ||
		cleanText(jobAd.employer?.contactCompanyName) ||
		cleanText(jobAd.footer?.companyName) ||
		(options.cardFallback?.company && options.cardFallback.company !== 'Unknown Employer'
			? options.cardFallback.company
			: null) ||
		'Unknown Employer';

	// Locations & Geo
	const locations = jobAd.locations ?? [];
	const primaryLoc = locations[0];
	const formattedLocations = locations
		.map((loc) => {
			const streetPart = [cleanText(loc.street), cleanText(loc.number)].filter(Boolean).join(' ');
			const cityPart = [cleanText(loc.city), cleanText(loc.cityPart)].filter(Boolean).join(' – ');
			return [streetPart, cityPart].filter(Boolean).join(', ');
		})
		.filter(Boolean);
	const uniqueLocations = Array.from(new Set(formattedLocations));
	const location =
		uniqueLocations.join(' / ') || options.cardFallback?.location || 'Czech Republic';
	const localityRegion = cleanText(primaryLoc?.region) || null;
	const latitude = parseCoordinate(primaryLoc?.latitude);
	const longitude = parseCoordinate(primaryLoc?.longitude);

	// Description from HTML content + structured sections
	const descChunks: string[] = [];
	if (jobAd.content?.htmlContent) {
		const d$ = cheerio.load(jobAd.content.htmlContent);
		const text = extractReadableHtmlText(d$);
		if (text) descChunks.push(text);
	}
	for (const section of jobAd.content?.sections ?? []) {
		const sTitle = decodeResidualHtmlEntities(cleanText(section.title));
		const sBody = section.text ? extractReadableHtmlText(cheerio.load(section.text)) : '';
		if (sTitle && sBody) {
			descChunks.push(`${sTitle}\n${sBody}`);
		} else if (sBody) {
			descChunks.push(sBody);
		}
	}
	const descriptionText = descChunks.join('\n\n').trim();

	// Benefits & Categories
	const benefits = Array.from(
		new Set(
			(jobAd.parameters?.benefitsObjects ?? []).map((b) => cleanText(b.label)).filter(Boolean),
		),
	);
	const categories = Array.from(
		new Set(
			[
				...(jobAd.fieldsObjects ?? []).map((f) => cleanText(f.label)),
				...(jobAd.professionsObjects ?? []).map((p) => cleanText(p.label)),
			].filter((c) => c && !isIgnoredCategoryName(c)),
		),
	);

	// Salary
	let salaryRaw: string | null = null;
	if (jobAd.salary && (jobAd.salary.min || jobAd.salary.max)) {
		const min = jobAd.salary.min ?? jobAd.salary.max;
		const max = jobAd.salary.max ?? jobAd.salary.min;
		const currency = jobAd.salary.currency ?? 'CZK';
		const period = (jobAd.salary.period ?? 'month').toLowerCase();
		salaryRaw =
			min !== max ? `${min} – ${max} ${currency} / ${period}` : `${min} ${currency} / ${period}`;
	}
	if (!salaryRaw) {
		salaryRaw =
			options.cardFallback?.salaryRaw ??
			(looksLikeSalaryText(title) && normalizeSalary(title).salaryMin !== null ? title : null) ??
			extractSalaryFromBodyText(descriptionText);
	}

	// Employment types, work mode, education, languages
	const rawEmployment = [
		...(jobAd.parameters?.employmentTypesObjects ?? []).map((e) => cleanText(e.label)),
		...(jobAd.parameters?.contractTypesObjects ?? []).map((c) => cleanText(c.label)),
		title,
		descriptionText.slice(0, 600),
	];
	const employmentTypes = normalizeEmploymentTypes(rawEmployment);

	const workMode = normalizeWorkMode(
		[
			benefits.join(' '),
			(options.cardFallback?.tags ?? []).join(' '),
			title,
			descriptionText.slice(0, 6000),
		].join(' '),
	);

	const requiredEducation = normalizeEducationLevel(jobAd.parameters?.requiredEducation);
	const explicitLangs = (jobAd.parameters?.requiredLanguages ?? [])
		.map((l) => [cleanText(l.language), cleanText(l.skill)].filter(Boolean).join(' '))
		.filter(Boolean);
	const requiredLanguages = extractLanguages(descriptionText, explicitLangs);

	// Dates
	const publishedRelativeRaw = options.cardFallback?.publishedRelativeRaw ?? null;
	const publishedAt =
		normalizePublishedDate(jobAd.validFrom, nowMs) ??
		normalizePublishedDate(publishedRelativeRaw, nowMs);
	const updatedAt = normalizeUpdatedDate(publishedRelativeRaw, nowMs);
	const validThrough = normalizeExpiryDate(publishedRelativeRaw, nowMs);

	// Recruiter Contacts
	const contactObj = jobAd.employer?.contact ?? jobAd.footer?.contact;
	const contactParts: string[] = contactObj ? sanitizeCapybaraContactParts(contactObj) : [];
	const explicitContactName = contactParts.length > 0 ? contactParts.join(' ') : null;
	const explicitPhones = [jobAd.employer?.phone, jobAd.footer?.phone]
		.map((p) => cleanText(p))
		.filter(Boolean);
	const explicitEmails = [jobAd.employer?.email].map((e) => cleanText(e)).filter(Boolean);

	const contacts =
		options.extractContacts === false
			? { contactName: null, contactEmails: [], contactPhones: [] }
			: extractRecruiterContacts(
					descriptionText,
					explicitContactName,
					explicitPhones,
					explicitEmails,
				);

	// Apply URL
	let applyUrl = canonicalUrl;
	if (options.replyPath) {
		try {
			const base = new URL(pageUrl);
			const replyUrl = new URL(`/${options.replyPath.replace(/^\/+/, '')}`, base.origin);
			replyUrl.searchParams.set('id', jobId);
			applyUrl = replyUrl.toString();
		} catch {
			applyUrl = canonicalUrl;
		}
	}

	return {
		jobId,
		url: pageUrl,
		canonicalUrl,
		applyUrl,
		languageMutation,
		sourceTemplate: 'branded-microsite',
		isExternalAts: false,
		title,
		company,
		companyUrl: (() => {
			try {
				return new URL(pageUrl).origin;
			} catch {
				return null;
			}
		})(),
		location,
		localityRegion,
		latitude,
		longitude,
		workMode,
		employmentTypes,
		categories,
		salaryRaw,
		benefits,
		requiredEducation,
		requiredLanguages,
		descriptionText,
		contactName: contacts.contactName,
		contactEmails: contacts.contactEmails,
		contactPhones: contacts.contactPhones,
		publishedAt,
		updatedAt,
		publishedRelativeRaw,
		validThrough,
		externalAtsUrl: null,
	};
}

export function mergeExternalAtsEnrichment(
	primary: JobDetailDraft,
	external: JobDetailDraft,
): JobDetailDraft {
	const mergedBenefits = Array.from(new Set([...primary.benefits, ...external.benefits]));
	const mergedEmails = Array.from(new Set([...primary.contactEmails, ...external.contactEmails]));
	const mergedPhones = Array.from(new Set([...primary.contactPhones, ...external.contactPhones]));
	const mergedLanguages = Array.from(
		new Set([...primary.requiredLanguages, ...external.requiredLanguages]),
	);

	return {
		...primary,
		sourceTemplate: 'external-ats',
		isExternalAts: true,
		applyUrl: external.applyUrl || primary.applyUrl,
		salaryRaw: primary.salaryRaw ?? external.salaryRaw,
		benefits: mergedBenefits,
		requiredLanguages: mergedLanguages,
		descriptionText:
			external.descriptionText.length > primary.descriptionText.length
				? external.descriptionText
				: primary.descriptionText,
		contactName: primary.contactName ?? external.contactName,
		contactEmails: mergedEmails,
		contactPhones: mergedPhones,
	};
}

export function composeNormalizedJobRecord(
	draft: JobDetailDraft,
	scrapedAt: string = new Date().toISOString(),
): NormalizedJobRecord {
	const parsedSalary = normalizeSalary(draft.salaryRaw);
	const nowMs = Date.parse(scrapedAt);
	const validThroughMs = draft.validThrough ? Date.parse(draft.validThrough) : Number.NaN;
	const status: 'active' | 'expired' =
		!Number.isNaN(validThroughMs) && validThroughMs < nowMs ? 'expired' : 'active';

	return {
		jobId: draft.jobId,
		url: draft.url,
		canonicalUrl: draft.canonicalUrl,
		applyUrl: draft.applyUrl,
		languageMutation: draft.languageMutation,
		sourceTemplate: draft.sourceTemplate,
		isExternalAts: draft.isExternalAts,
		title: draft.title,
		company: draft.company,
		companyUrl: draft.companyUrl,
		location: draft.location,
		localityRegion: draft.localityRegion,
		latitude: draft.latitude,
		longitude: draft.longitude,
		workMode: draft.workMode,
		employmentTypes: draft.employmentTypes,
		categories: draft.categories,
		salaryRaw: parsedSalary.salaryRaw,
		salaryMin: parsedSalary.salaryMin,
		salaryMax: parsedSalary.salaryMax,
		salaryCurrency: parsedSalary.salaryCurrency,
		salaryPeriod: parsedSalary.salaryPeriod,
		benefits: draft.benefits,
		requiredEducation: draft.requiredEducation,
		requiredLanguages: draft.requiredLanguages,
		descriptionText: draft.descriptionText,
		contactName: draft.contactName,
		contactEmails: draft.contactEmails,
		contactPhones: draft.contactPhones,
		publishedAt: draft.publishedAt,
		updatedAt: draft.updatedAt,
		publishedRelativeRaw: draft.publishedRelativeRaw,
		validThrough: draft.validThrough,
		status,
		scrapedAt,
	};
}
