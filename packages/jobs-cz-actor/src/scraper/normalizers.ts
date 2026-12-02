import type {
	EducationLevel,
	EmploymentType,
	SalaryCurrency,
	SalaryPeriod,
	WorkMode,
} from './contracts.ts';

export interface ParsedSalary {
	readonly salaryRaw: string | null;
	readonly salaryMin: number | null;
	readonly salaryMax: number | null;
	readonly salaryCurrency: SalaryCurrency | null;
	readonly salaryPeriod: SalaryPeriod | null;
}

export interface ParsedContacts {
	readonly contactName: string | null;
	readonly contactEmails: readonly string[];
	readonly contactPhones: readonly string[];
}

const IGNORED_EMAIL_LOCAL_PARTS = new Set([
	'noreply',
	'no-reply',
	'donotreply',
	'do-not-reply',
	'privacy',
	'gdpr',
	'abuse',
	'webmaster',
	'postmaster',
	'mailer-daemon',
	'pomuzeme',
]);

const IGNORED_EMAIL_DOMAINS = new Set([
	'jobs.cz',
	'lmc.eu',
	'lmc.cz',
	'teamio.com',
	'almacareer.com',
	'example.com',
]);

const CZECH_AND_ENGLISH_MONTHS: Readonly<Record<string, number>> = {
	// Czech (nominative + genitive, with and without diacritics)
	leden: 0,
	ledna: 0,
	únor: 1,
	února: 1,
	unor: 1,
	unora: 1,
	březen: 2,
	března: 2,
	brezen: 2,
	brezna: 2,
	duben: 3,
	dubna: 3,
	květen: 4,
	května: 4,
	kveten: 4,
	kvetna: 4,
	červen: 5,
	června: 5,
	cerven: 5,
	cervna: 5,
	červenec: 6,
	července: 6,
	cervenec: 6,
	cervence: 6,
	srpen: 7,
	srpna: 7,
	září: 8,
	zari: 8,
	říjen: 9,
	října: 9,
	rijen: 9,
	rijna: 9,
	listopad: 10,
	listopadu: 10,
	prosinec: 11,
	prosince: 11,
	// English (full + short)
	january: 0,
	jan: 0,
	february: 1,
	feb: 1,
	march: 2,
	mar: 2,
	april: 3,
	apr: 3,
	may: 4,
	june: 5,
	jun: 5,
	july: 6,
	jul: 6,
	august: 7,
	aug: 7,
	september: 8,
	sep: 8,
	sept: 8,
	october: 9,
	oct: 9,
	november: 10,
	nov: 10,
	december: 11,
	dec: 11,
};

const EXPIRY_HINT_RE = /\b(?:konci|ends?|expir(?:es|ing))\b/i;

export function stripInvisibleChars(raw: string): string {
	return raw
		.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
		.replace(/\u00a0/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function stripInvisibleCharsMultiline(raw: string): string {
	return raw
		.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
		.replace(/\u00a0/g, ' ')
		.replace(/\r\n?/g, '\n')
		.replace(/[ \t]+/g, ' ')
		.replace(/[ \t]*\n[ \t]*/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function toAsciiLower(raw: string): string {
	return stripInvisibleChars(raw)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
}

function parseCompactNumber(rawToken: string): number | null {
	const cleaned = rawToken.trim().toLowerCase();
	const hasK = cleaned.endsWith('k') || /tis\.?$/.test(cleaned);
	let numericPart = cleaned.replace(/(?:k|tis\.?)$/, '').replace(/[\s\u00a0]/g, '');

	// Handle European dot or comma thousands separators (e.g. 95.000 or 5,500)
	if (/^\d{1,3}(?:\.\d{3})+$/.test(numericPart)) {
		numericPart = numericPart.replace(/\./g, '');
	} else if (/^\d{1,3}(?:,\d{3})+$/.test(numericPart)) {
		numericPart = numericPart.replace(/,/g, '');
	} else {
		numericPart = numericPart.replace(/,/g, '.');
	}

	if (!/^\d+(?:\.\d+)?$/.test(numericPart)) return null;
	const parsed = Number.parseFloat(numericPart);
	if (!Number.isFinite(parsed)) return null;
	return Math.round(hasK ? parsed * 1000 : parsed);
}

export function normalizeSalary(raw: string | null | undefined): ParsedSalary {
	if (!raw) {
		return {
			salaryRaw: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
		};
	}

	const bounded = stripInvisibleChars(raw.slice(0, 220));
	if (!bounded) {
		return {
			salaryRaw: null,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency: null,
			salaryPeriod: null,
		};
	}

	const lower = toAsciiLower(bounded);

	let salaryCurrency: SalaryCurrency | null = null;
	if (/\b(?:czk|kc)\b/.test(lower) || /kč/i.test(bounded)) {
		salaryCurrency = 'CZK';
	} else if (/\beur\b|€/i.test(lower)) {
		salaryCurrency = 'EUR';
	} else if (/\busd\b|\$/i.test(lower)) {
		salaryCurrency = 'USD';
	}

	let salaryPeriod: SalaryPeriod | null = null;
	if (/(?:\/\s*h(?:od)?|za\s*hod|per\s*hour|hourly|\/\s*hr)/i.test(lower)) {
		salaryPeriod = 'hour';
	} else if (/(?:\/\s*d(?:en|ay)|md\b|man-?day|daily|za\s*den)/i.test(lower)) {
		salaryPeriod = 'day';
	} else if (/(?:\/\s*(?:rok|year|yr)|annual|rocne)/i.test(lower)) {
		salaryPeriod = 'year';
	} else if (/(?:\/\s*(?:mes|month|mo)|mesicne|monthly)/i.test(lower)) {
		salaryPeriod = 'month';
	}

	// Support shorthand ranges like "75-95.000 Kč", "75–95 tis. Kč", or "75-95k Kč" without matching spaced thousands like "60 000 – 110 000"
	const shorthandRange =
		/(?:^|[^\d\s.,])(\d{2,3})\s*[-–—]\s*(\d{2,3}(?:\.\d{3}|\s*(?:k|tis\.?)))(?!\p{L})/iu.exec(
			bounded,
		);
	let values: number[] = [];
	if (shorthandRange) {
		const left = Number.parseInt(shorthandRange[1], 10);
		const right = parseCompactNumber(shorthandRange[2]);
		if (Number.isFinite(left) && left >= 10 && right !== null && right >= 10_000) {
			values = [left * 1000, right];
		}
	}

	if (values.length === 0) {
		// Strip currency tokens before matching so "72000 Kč" never triggers compact "k" multiplier on "72000 K"
		const numericScanText = bounded.replace(/(?<!\p{L})(?:kč|czk|kc|eur|usd)(?!\p{L})/giu, ' ');
		const matches =
			numericScanText.match(
				/\d{1,3}(?:[\s.,]\d{3})+|\d+(?:\.\d+)?\s*(?:k|tis\.?)(?!\p{L})|\d{3,7}/giu,
			) ?? [];
		values = matches
			.map((token) => parseCompactNumber(token))
			.filter((v): v is number => v !== null && v > 0);
	}

	if (values.length === 0) {
		return {
			salaryRaw: bounded,
			salaryMin: null,
			salaryMax: null,
			salaryCurrency,
			salaryPeriod,
		};
	}

	const salaryMin = values[0];
	const salaryMax = values.length > 1 ? Math.max(values[0], values[1]) : values[0];

	if (!salaryCurrency) {
		salaryCurrency = 'CZK';
	}

	if (!salaryPeriod) {
		if (salaryCurrency === 'CZK' && salaryMax < 2500) {
			salaryPeriod = 'hour';
		} else if (salaryCurrency === 'CZK' && salaryMax < 15_000) {
			salaryPeriod = 'day';
		} else if (salaryCurrency === 'CZK' && salaryMax > 450_000) {
			salaryPeriod = 'year';
		} else {
			salaryPeriod = 'month';
		}
	}

	return {
		salaryRaw: bounded,
		salaryMin,
		salaryMax,
		salaryCurrency,
		salaryPeriod,
	};
}

function sanitizeIsoDate(raw: string): string {
	// Fix malformed Jobs.cz beta validThrough strings like "2026-12-23T23:59:59.999+01:00T23:59"
	return raw.replace(/([+-]\d{2}:\d{2}|Z)T\d{2}:\d{2}(?::\d{2})?$/, '$1');
}

const UPDATE_HINT_RE = /^(?:aktualizov\w*|updated)\b/i;

function parseRelativeOrExplicitDate(
	trimmed: string,
	asciiLower: string,
	nowMs: number,
): string | null {
	// ISO 8601 date or datetime
	if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
		const parsed = Date.parse(sanitizeIsoDate(trimmed));
		if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
	}

	// Czech numeric date DD.MM.YYYY
	const czDateMatch = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(trimmed);
	if (czDateMatch) {
		const day = Number.parseInt(czDateMatch[1], 10);
		const month = Number.parseInt(czDateMatch[2], 10);
		const year = Number.parseInt(czDateMatch[3], 10);
		if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
			const utc = Date.UTC(year, month - 1, day, 9, 0, 0);
			if (!Number.isNaN(utc)) return new Date(utc).toISOString();
		}
	}

	if (/\b(?:dnes|today|just now|prave ted)\b/.test(asciiLower)) {
		return new Date(nowMs).toISOString();
	}

	if (/\b(?:vcera|yesterday)\b/.test(asciiLower)) {
		return new Date(nowMs - 86_400_000).toISOString();
	}

	const minutesMatch =
		/pred\s+(\d{1,3})\s+min(?:ut(?:ami|ou|y)?)?|(\d{1,3})\s+min(?:utes?)?\s+ago/.exec(asciiLower);
	if (minutesMatch) {
		const minutes = Number.parseInt(minutesMatch[1] ?? minutesMatch[2], 10);
		return new Date(nowMs - minutes * 60_000).toISOString();
	}
	if (/\b(?:pred\s+minutou|a\s+minute\s+ago)\b/.test(asciiLower)) {
		return new Date(nowMs - 60_000).toISOString();
	}

	const hoursMatch = /pred\s+(\d{1,2})\s+hod|(\d{1,2})\s+hours?\s+ago/.exec(asciiLower);
	if (hoursMatch) {
		const hours = Number.parseInt(hoursMatch[1] ?? hoursMatch[2], 10);
		return new Date(nowMs - hours * 3_600_000).toISOString();
	}
	if (/\b(?:pred\s+hodinou|(?:an?|one)\s+hour\s+ago)\b/.test(asciiLower)) {
		return new Date(nowMs - 3_600_000).toISOString();
	}

	const daysMatch = /pred\s+(\d{1,3})\s+dn|(\d{1,3})\s+days?\s+ago/.exec(asciiLower);
	if (daysMatch) {
		const days = Number.parseInt(daysMatch[1] ?? daysMatch[2], 10);
		return new Date(nowMs - days * 86_400_000).toISOString();
	}

	const weeksMatch = /pred\s+(\d{1,2})\s+tydn|(\d{1,2})\s+weeks?\s+ago/.exec(asciiLower);
	if (weeksMatch) {
		const weeks = Number.parseInt(weeksMatch[1] ?? weeksMatch[2], 10);
		return new Date(nowMs - weeks * 7 * 86_400_000).toISOString();
	}
	if (/\b(?:pred\s+tydnem|(?:a|one)\s+week\s+ago)\b/.test(asciiLower)) {
		return new Date(nowMs - 7 * 86_400_000).toISOString();
	}

	// Czech & English day-month format: "26. listopadu", "25. november", "26 Nov 2026"
	const dayMonthMatch = /(?:^|[^\d])(\d{1,2})\.?\s+([a-z]{3,12})(?:\s+(\d{4}))?(?:\b|$)/.exec(
		asciiLower,
	);
	if (dayMonthMatch) {
		const day = Number.parseInt(dayMonthMatch[1], 10);
		const monthIndex = CZECH_AND_ENGLISH_MONTHS[dayMonthMatch[2]];
		if (day >= 1 && day <= 31 && monthIndex !== undefined) {
			const explicitYear = dayMonthMatch[3] ? Number.parseInt(dayMonthMatch[3], 10) : null;
			const nowDate = new Date(nowMs);
			let year = explicitYear ?? nowDate.getUTCFullYear();
			let utc = Date.UTC(year, monthIndex, day, 9, 0, 0);
			// If year was omitted and date appears more than 7 days in the future, it belongs to the previous year
			if (explicitYear === null && utc > nowMs + 7 * 86_400_000) {
				year -= 1;
				utc = Date.UTC(year, monthIndex, day, 9, 0, 0);
			}
			if (!Number.isNaN(utc)) return new Date(utc).toISOString();
		}
	}

	// English month-day format: "Nov 26", "November 26, 2026"
	const monthDayMatch = /\b([a-z]{3,10})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/.exec(
		asciiLower,
	);
	if (monthDayMatch) {
		const monthIndex = CZECH_AND_ENGLISH_MONTHS[monthDayMatch[1]];
		const day = Number.parseInt(monthDayMatch[2], 10);
		if (day >= 1 && day <= 31 && monthIndex !== undefined) {
			const explicitYear = monthDayMatch[3] ? Number.parseInt(monthDayMatch[3], 10) : null;
			const nowDate = new Date(nowMs);
			let year = explicitYear ?? nowDate.getUTCFullYear();
			let utc = Date.UTC(year, monthIndex, day, 9, 0, 0);
			if (explicitYear === null && utc > nowMs + 7 * 86_400_000) {
				year -= 1;
				utc = Date.UTC(year, monthIndex, day, 9, 0, 0);
			}
			if (!Number.isNaN(utc)) return new Date(utc).toISOString();
		}
	}

	const fallbackMs = Date.parse(trimmed);
	if (!Number.isNaN(fallbackMs)) {
		return new Date(fallbackMs).toISOString();
	}

	return null;
}

export function normalizePublishedDate(
	raw: string | null | undefined,
	nowMs: number = Date.now(),
): string | null {
	if (!raw) return null;
	const trimmed = stripInvisibleChars(raw.slice(0, 120));
	if (!trimmed) return null;

	const asciiLower = toAsciiLower(trimmed);

	// Expiry phrases ("Končí zítra", "Končí za 3 dny", "Ends tomorrow") belong in validThrough, not publishedAt
	if (EXPIRY_HINT_RE.test(asciiLower)) {
		return null;
	}

	// Update phrases ("Aktualizováno ...") belong in updatedAt unless a parenthetical publish clause is present
	if (UPDATE_HINT_RE.test(asciiLower)) {
		const parenthetical = /\(\s*(?:pridano|vlozeno|added|posted|published)\s+([^)]+)\)/i.exec(
			asciiLower,
		);
		if (!parenthetical?.[1]) return null;
		const inner = parenthetical[1].trim();
		return parseRelativeOrExplicitDate(inner, inner, nowMs);
	}

	return parseRelativeOrExplicitDate(trimmed, asciiLower, nowMs);
}

export function normalizeUpdatedDate(
	raw: string | null | undefined,
	nowMs: number = Date.now(),
): string | null {
	if (!raw) return null;
	const trimmed = stripInvisibleChars(raw.slice(0, 120));
	if (!trimmed) return null;

	const asciiLower = toAsciiLower(trimmed);
	if (EXPIRY_HINT_RE.test(asciiLower)) {
		return null;
	}

	// ISO 8601 date or datetime (e.g. JSON-LD dateModified)
	if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
		const parsed = Date.parse(sanitizeIsoDate(trimmed));
		if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
	}

	if (!UPDATE_HINT_RE.test(asciiLower)) {
		return null;
	}

	// Strip trailing parenthetical publish clause such as "(přidáno před týdnem)"
	const withoutParenthetical = asciiLower.replace(/\([^)]*\)/g, '').trim();
	return parseRelativeOrExplicitDate(withoutParenthetical, withoutParenthetical, nowMs);
}

export function normalizeExpiryDate(
	raw: string | null | undefined,
	nowMs: number = Date.now(),
): string | null {
	if (!raw) return null;
	const trimmed = stripInvisibleChars(raw.slice(0, 120));
	if (!trimmed) return null;

	// ISO date (including malformed Jobs.cz beta validThrough suffix)
	if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
		const parsed = Date.parse(sanitizeIsoDate(trimmed));
		if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
	}

	const lower = toAsciiLower(trimmed);
	if (!EXPIRY_HINT_RE.test(lower)) return null;

	if (/\b(?:dnes|today)\b/.test(lower)) {
		return new Date(nowMs).toISOString();
	}
	if (/\b(?:zitra|tomorrow)\b/.test(lower)) {
		return new Date(nowMs + 86_400_000).toISOString();
	}
	const inDaysMatch = /(?:za|in)\s+(\d{1,3})\s+(?:dn|days?)/.exec(lower);
	if (inDaysMatch) {
		const days = Number.parseInt(inDaysMatch[1], 10);
		return new Date(nowMs + days * 86_400_000).toISOString();
	}
	const inHoursMatch = /(?:za|in)\s+(\d{1,3})\s+(?:hodin[uy]?|hod\.?|h\b|hours?|hrs?)/.exec(lower);
	if (inHoursMatch) {
		const hours = Number.parseInt(inHoursMatch[1], 10);
		return new Date(nowMs + hours * 3_600_000).toISOString();
	}
	const inMinutesMatch = /(?:za|in)\s+(\d{1,4})\s+(?:minut[uy]?|min\.?|minutes?|mins?)/.exec(lower);
	if (inMinutesMatch) {
		const minutes = Number.parseInt(inMinutesMatch[1], 10);
		return new Date(nowMs + minutes * 60_000).toISOString();
	}
	return null;
}

export function normalizeWorkMode(text: string): WorkMode {
	const rawLower = toAsciiLower(text);

	// Explicit 100% on-site / no-remote-or-hybrid statements override generic badges
	if (
		/\b100\s*%\s*on[\s-]?site\b/.test(rawLower) ||
		/(?:remote|prace\s+na\s+dalku)[^.\n]{0,45}(?:neni\s+mozna|not\s+possible)/.test(rawLower)
	) {
		return 'on-site';
	}

	// Strip negated remote phrases (e.g. "No full remote", "full remote nenabízíme") before matching
	const lower = rawLower
		.replace(/\b(?:no|not|without|bez)\s+(?:full[\s-]?)?(?:remote|home\s*office)\b/g, ' ')
		.replace(/\bfull[\s-]?remote\s+(?:nenabizime|not\s+available|not\s+possible)\b/g, ' ');

	if (
		/\b(?:full[\s-]?remote|100\s*%\s*remote|plne\s*(?:z\s*domova|na\s*dalku)|prace\s*z\s*domova\s*100%|fully\s*remote)\b/.test(
			lower,
		)
	) {
		return 'remote';
	}
	if (
		/\b(?:hybrid|hybridn[ie]|home\s*office|obcasn(?:a|e)\s*prace\s*z\s*domova|occasional\s*work\s*from\s*home|partial\s*remote|castec(?:ny|neho)\s*home\s*office)\b/.test(
			lower,
		)
	) {
		return 'hybrid';
	}
	if (/\b(?:remote|prace\s*z\s*domova|z\s*domova|work\s*from\s*home)\b/.test(lower)) {
		return 'remote';
	}
	return 'on-site';
}

export function normalizeEmploymentTypes(rawItems: readonly string[]): readonly EmploymentType[] {
	const found = new Set<EmploymentType>();
	const combined = toAsciiLower(rawItems.join(' | '));

	if (
		/\b(?:hpp|plny\s*uvazek|full[\s_-]?time|pracovni\s*pomer|pracovni\s*smlouva|employment\s*contract)\b/.test(
			combined,
		)
	) {
		found.add('full-time');
	}
	if (/\b(?:zkraceny|part[\s_-]?time|castecny)\b/.test(combined)) {
		found.add('part-time');
	}
	if (/\b(?:ico|zivnost|contractor|freelance|b2b)\b/.test(combined)) {
		found.add('contractor');
	}
	if (/\b(?:staz|internship|trainee)\b/.test(combined)) {
		found.add('internship');
	}
	if (/\b(?:brigada|dpp|dpc|temporary)\b/.test(combined)) {
		found.add('temporary');
	}

	return Array.from(found);
}

export function normalizeEducationLevel(raw: string | null | undefined): EducationLevel | null {
	if (!raw) return null;
	const lower = toAsciiLower(raw);
	if (/\b(?:neni\s*podstatne|not\s*important|not\s*required|bez\s*pozadavku)\b/.test(lower)) {
		return null;
	}
	if (
		/\b(?:vysokoskol\w*|univerzit\w*|university|bachelor|master|vs|magister\w*|bakalar\w*)\b/.test(
			lower,
		)
	) {
		return 'university';
	}
	if (
		/\b(?:maturit\w*|stredoskol\w*|stredni\w*|vyssi\s*odborn\w*|high[\s-]?school|secondary)\b/.test(
			lower,
		)
	) {
		return 'high-school';
	}
	if (/\b(?:vyucen\w*|odborn\w*|vocational)\b/.test(lower)) {
		return 'vocational';
	}
	if (/\b(?:zakladni|elementary)\b/.test(lower)) {
		return 'elementary';
	}
	return null;
}

const KNOWN_LANGUAGES: ReadonlyArray<readonly [RegExp, string]> = [
	[/\b(?:cestina|cesky|czech)\b/, 'Czech'],
	[/\b(?:anglictina|anglicky|english)\b/, 'English'],
	[/\b(?:nemcina|nemecky|german)\b/, 'German'],
	[/\b(?:slovenstina|slovensky|slovak)\b/, 'Slovak'],
	[/\b(?:francouzstina|francouzsky|french)\b/, 'French'],
	[/\b(?:spanelstina|spanelsky|spanish)\b/, 'Spanish'],
	[/\b(?:polstina|polsky|polish)\b/, 'Polish'],
];

export function extractLanguages(
	text: string,
	explicitList: readonly string[] = [],
): readonly string[] {
	const found = new Set<string>();
	const combined = toAsciiLower(`${explicitList.join(' ')} ${text.slice(0, 6000)}`);
	for (const [pattern, label] of KNOWN_LANGUAGES) {
		if (pattern.test(combined)) {
			found.add(label);
		}
	}
	return Array.from(found);
}

function normalizePhoneValue(raw: string): string | null {
	const cleaned = stripInvisibleChars(raw).replace(/^tel:/i, '').replace(/[()]/g, '').trim();
	if (!cleaned) return null;

	const digitsOnly = cleaned.replace(/\D/g, '');
	if (digitsOnly.length < 9 || digitsOnly.length > 15) return null;

	// Format 9-digit local Czech numbers cleanly with +420 prefix
	if (digitsOnly.length === 9 && !cleaned.startsWith('+') && !cleaned.startsWith('00')) {
		return `+420 ${digitsOnly.slice(0, 3)} ${digitsOnly.slice(3, 6)} ${digitsOnly.slice(6, 9)}`;
	}
	if (digitsOnly.length === 12 && (digitsOnly.startsWith('420') || digitsOnly.startsWith('421'))) {
		return `+${digitsOnly.slice(0, 3)} ${digitsOnly.slice(3, 6)} ${digitsOnly.slice(6, 9)} ${digitsOnly.slice(9, 12)}`;
	}

	const normalized = cleaned.replace(/[\s.-]+/g, ' ').trim();
	return normalized.startsWith('00') ? `+${normalized.slice(2)}` : normalized;
}

/**
 * ReDoS-safe linear extraction of recruiter emails and Czech/international phone numbers
 * on a strictly bounded text slice, filtering out noreply and platform noise.
 */
export function extractRecruiterContacts(
	text: string,
	explicitContactName?: string | null,
	explicitPhones: readonly string[] = [],
	explicitEmails: readonly string[] = [],
): ParsedContacts {
	const slice = stripInvisibleChars(text.slice(0, 20_000));

	// Linear-time bounded email matcher (no nested quantifiers)
	const emailRegex = /\b[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]{1,63}(?:\.[a-zA-Z0-9-]{1,63}){1,4}\b/g;
	const rawEmails = [
		...explicitEmails.map((e) => e.replace(/^mailto:/i, '').split('?')[0]),
		...(slice.match(emailRegex) ?? []),
	];
	const emails: string[] = [];
	const seenEmails = new Set<string>();

	for (const candidate of rawEmails) {
		const lower = candidate.trim().toLowerCase();
		const [local, domain] = lower.split('@');
		if (!local || !domain) continue;
		if (IGNORED_EMAIL_LOCAL_PARTS.has(local)) continue;
		if (IGNORED_EMAIL_DOMAINS.has(domain)) continue;
		if (seenEmails.has(lower)) continue;
		seenEmails.add(lower);
		emails.push(lower);
		if (emails.length >= 5) break;
	}

	// Collect explicit phone numbers (e.g. from data-test="jd-contact-phone", tel: links, GraphQL)
	// plus international & keyword-prefixed Czech 9-digit numbers from text
	const intlPhoneRegex = /(?:\+420|\+421|\+\d{1,3})[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{3}\b/g;
	const labeledLocalPhoneRegex =
		/(?:tel(?:efon|\.)?|phone|mobil|kontakt)\s*:?\s*(\d{3}[\s.-]?\d{3}[\s.-]?\d{3})\b/gi;

	const rawPhoneCandidates: string[] = [...explicitPhones, ...(slice.match(intlPhoneRegex) ?? [])];
	for (const match of slice.matchAll(labeledLocalPhoneRegex)) {
		if (match[1]) rawPhoneCandidates.push(match[1]);
	}

	const phones: string[] = [];
	const seenPhones = new Set<string>();

	for (const candidate of rawPhoneCandidates) {
		const normalized = normalizePhoneValue(candidate);
		if (!normalized) continue;
		const digitsOnly = normalized.replace(/\D/g, '');
		if (seenPhones.has(digitsOnly)) continue;
		seenPhones.add(digitsOnly);
		phones.push(normalized);
		if (phones.length >= 4) break;
	}

	const cleanedName = explicitContactName ? stripInvisibleChars(explicitContactName) : '';
	const contactName = cleanedName ? cleanedName.slice(0, 120) : null;

	return {
		contactName,
		contactEmails: emails,
		contactPhones: phones,
	};
}
