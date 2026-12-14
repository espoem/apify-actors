export interface EmaAcknowledgement {
	readonly source: 'ema';
	readonly licence: 'EMA legal notice';
	readonly notice_url: 'https://www.ema.europa.eu/en/about-us/legal-notice';
	readonly credited_to: 'European Medicines Agency';
}

export type AuthorisationStatus = 'authorised' | 'withdrawn' | 'suspended' | 'refused';

/** Normalized EMA EPAR medicine record matching `medicine.record.v1`. */
export interface MedicineRecord {
	readonly product_number: string;
	readonly name: string;
	readonly active_substance: string;
	readonly therapeutic_areas?: readonly string[];
	readonly atc_code?: string | null;
	readonly authorisation_status: AuthorisationStatus;
	readonly authorised_on?: string | null;
	readonly marketing_authorisation_holder: string;
	readonly epar_url: string;
	readonly acknowledgement: EmaAcknowledgement;
}

export interface RecordIssue {
	readonly path: string;
	readonly rule: string;
}

export type RecordValidation<T = MedicineRecord> =
	| { readonly valid: true; readonly record: T }
	| { readonly valid: false; readonly issues: readonly RecordIssue[] };

const PRODUCT_NUMBER = /^EMEA\/H\/C\/(?!0{6}$)[0-9]{6}$/;
const ATC_CODE = /^[A-Z][0-9]{2}[A-Z]{2}[0-9]{2}$/;
const ISO_DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const VALID_STATUSES = new Set<string>(['authorised', 'withdrawn', 'suspended', 'refused']);

function hasControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
			return true;
		}
	}
	return false;
}

function isCleanString(value: unknown, maxLength = 500): value is string {
	return (
		typeof value === 'string' &&
		value.length <= maxLength &&
		value.trim().length > 0 &&
		!hasControlChar(value)
	);
}

function isValidCalendarDate(value: unknown): value is string {
	if (typeof value !== 'string') return false;
	const match = ISO_DATE.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

function isValidHttpUrl(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return false;
	if (hasControlChar(value) || /\s/.test(value) || !URL.canParse(value)) return false;
	const parsed = new URL(value);
	return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'] as const;

function hasForbiddenKeys(obj: object): boolean {
	for (const key of FORBIDDEN_KEYS) {
		if (Object.hasOwn(obj, key)) {
			return true;
		}
	}
	return false;
}

export function validateMedicineRecord(candidate: unknown): RecordValidation {
	if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
		return { valid: false, issues: [{ path: '/', rule: 'type' }] };
	}
	if (hasForbiddenKeys(candidate)) {
		return { valid: false, issues: [{ path: '/', rule: 'prototype-pollution' }] };
	}

	const issues: RecordIssue[] = [];
	const rec = candidate as Record<string, unknown>;

	if (typeof rec['product_number'] !== 'string' || !PRODUCT_NUMBER.test(rec['product_number'])) {
		issues.push({ path: '/product_number', rule: 'pattern' });
	}
	if (!isCleanString(rec['name'])) {
		issues.push({ path: '/name', rule: 'pattern' });
	}
	if (!isCleanString(rec['active_substance'])) {
		issues.push({ path: '/active_substance', rule: 'pattern' });
	}
	if (
		rec['therapeutic_areas'] !== undefined &&
		(!Array.isArray(rec['therapeutic_areas']) ||
			rec['therapeutic_areas'].length > 50 ||
			!rec['therapeutic_areas'].every((v) => isCleanString(v)))
	) {
		issues.push({ path: '/therapeutic_areas', rule: 'items' });
	}
	if (
		rec['atc_code'] !== undefined &&
		rec['atc_code'] !== null &&
		(typeof rec['atc_code'] !== 'string' || !ATC_CODE.test(rec['atc_code']))
	) {
		issues.push({ path: '/atc_code', rule: 'pattern' });
	}
	if (
		typeof rec['authorisation_status'] !== 'string' ||
		!VALID_STATUSES.has(rec['authorisation_status'])
	) {
		issues.push({ path: '/authorisation_status', rule: 'enum' });
	}
	if (
		rec['authorised_on'] !== undefined &&
		rec['authorised_on'] !== null &&
		!isValidCalendarDate(rec['authorised_on'])
	) {
		issues.push({ path: '/authorised_on', rule: 'date' });
	}
	if (!isCleanString(rec['marketing_authorisation_holder'])) {
		issues.push({ path: '/marketing_authorisation_holder', rule: 'pattern' });
	}
	if (!isValidHttpUrl(rec['epar_url'])) {
		issues.push({ path: '/epar_url', rule: 'uri' });
	}

	const ack = rec['acknowledgement'];
	if (typeof ack !== 'object' || ack === null || Array.isArray(ack)) {
		issues.push({ path: '/acknowledgement', rule: 'type' });
	} else {
		const a = ack as Record<string, unknown>;
		if (a['source'] !== 'ema') issues.push({ path: '/acknowledgement/source', rule: 'const' });
		if (a['licence'] !== 'EMA legal notice') {
			issues.push({ path: '/acknowledgement/licence', rule: 'const' });
		}
		if (a['notice_url'] !== 'https://www.ema.europa.eu/en/about-us/legal-notice') {
			issues.push({ path: '/acknowledgement/notice_url', rule: 'const' });
		}
		if (a['credited_to'] !== 'European Medicines Agency') {
			issues.push({ path: '/acknowledgement/credited_to', rule: 'const' });
		}
	}

	if (issues.length > 0) {
		return { valid: false, issues: issues.slice(0, 10) };
	}

	return { valid: true, record: rec as unknown as MedicineRecord };
}
