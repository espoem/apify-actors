export interface GeoPoint {
	readonly latitude: number;
	readonly longitude: number;
}

export interface ProviderAddress {
	readonly region: string;
	readonly district: string;
	readonly municipality: string;
	readonly postal_code: string;
	readonly street?: string | null;
	readonly house_number?: string | null;
	readonly country_code: 'CZ';
}

export interface ProviderContacts {
	readonly phone?: string | null;
	readonly email?: string | null;
	readonly website?: string | null;
}

/** Normalized NRPZS place-of-care record matching `provider.record.v1`. */
export interface ProviderRecord {
	readonly ico: string;
	readonly place_of_care_id: string;
	readonly name: string;
	readonly legal_name?: string | null;
	readonly provider_type: string;
	readonly specialties: readonly string[];
	readonly care_forms?: readonly string[];
	readonly address: ProviderAddress;
	readonly geo?: GeoPoint | null;
	readonly contacts?: ProviderContacts;
}

export interface RecordIssue {
	readonly path: string;
	readonly rule: string;
}

export type RecordValidation<T = ProviderRecord> =
	| { readonly valid: true; readonly record: T }
	| { readonly valid: false; readonly issues: readonly RecordIssue[] };

const PLACE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const POSTAL_CODE = /^[0-9]{5}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function hasControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
			return true;
		}
	}
	return false;
}

function isCleanNonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0 && !hasControlChar(value);
}

function isValidHttpUrl(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
		return false;
	}
	if (hasControlChar(value) || /\s/.test(value)) {
		return false;
	}
	if (!URL.canParse(value)) {
		return false;
	}
	const parsed = new URL(value);
	return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

/** Czech 8-digit IČO modulo-11 checksum. */
export function hasValidIcoChecksum(value: string): boolean {
	if (!/^[0-9]{8}$/.test(value)) {
		return false;
	}
	let weightedSum = 0;
	for (let index = 0; index < 7; index += 1) {
		weightedSum += Number(value[index]) * (8 - index);
	}
	const remainder = weightedSum % 11;
	const expectedCheck = remainder === 0 ? 1 : remainder === 1 ? 0 : 11 - remainder;
	return Number(value[7]) === expectedCheck;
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

/** Validates an unknown candidate against `provider.record.v1` (including IČO mod-11 and prototype-pollution guards). */
export function validateProviderRecord(candidate: unknown): RecordValidation {
	if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
		return { valid: false, issues: [{ path: '/', rule: 'type' }] };
	}
	if (hasForbiddenKeys(candidate)) {
		return { valid: false, issues: [{ path: '/', rule: 'prototype-pollution' }] };
	}

	const issues: RecordIssue[] = [];
	const rec = candidate as Record<string, unknown>;

	if (typeof rec['ico'] !== 'string' || !hasValidIcoChecksum(rec['ico'])) {
		issues.push({ path: '/ico', rule: 'ico-mod11' });
	}
	if (typeof rec['place_of_care_id'] !== 'string' || !PLACE_ID.test(rec['place_of_care_id'])) {
		issues.push({ path: '/place_of_care_id', rule: 'pattern' });
	}
	if (!isCleanNonEmptyString(rec['name'])) {
		issues.push({ path: '/name', rule: 'pattern' });
	}
	if (
		rec['legal_name'] !== undefined &&
		rec['legal_name'] !== null &&
		!isCleanNonEmptyString(rec['legal_name'])
	) {
		issues.push({ path: '/legal_name', rule: 'pattern' });
	}
	if (!isCleanNonEmptyString(rec['provider_type'])) {
		issues.push({ path: '/provider_type', rule: 'pattern' });
	}

	if (
		!Array.isArray(rec['specialties']) ||
		rec['specialties'].length === 0 ||
		!rec['specialties'].every(isCleanNonEmptyString)
	) {
		issues.push({ path: '/specialties', rule: 'minItems' });
	}
	if (
		rec['care_forms'] !== undefined &&
		(!Array.isArray(rec['care_forms']) || !rec['care_forms'].every(isCleanNonEmptyString))
	) {
		issues.push({ path: '/care_forms', rule: 'items' });
	}

	const addr = rec['address'];
	if (typeof addr !== 'object' || addr === null || Array.isArray(addr)) {
		issues.push({ path: '/address', rule: 'type' });
	} else {
		const a = addr as Record<string, unknown>;
		if (!isCleanNonEmptyString(a['region']))
			issues.push({ path: '/address/region', rule: 'pattern' });
		if (!isCleanNonEmptyString(a['district']))
			issues.push({ path: '/address/district', rule: 'pattern' });
		if (!isCleanNonEmptyString(a['municipality'])) {
			issues.push({ path: '/address/municipality', rule: 'pattern' });
		}
		if (typeof a['postal_code'] !== 'string' || !POSTAL_CODE.test(a['postal_code'])) {
			issues.push({ path: '/address/postal_code', rule: 'pattern' });
		}
		if (a['country_code'] !== 'CZ') {
			issues.push({ path: '/address/country_code', rule: 'const' });
		}
		if (a['street'] !== undefined && a['street'] !== null && !isCleanNonEmptyString(a['street'])) {
			issues.push({ path: '/address/street', rule: 'pattern' });
		}
		if (
			a['house_number'] !== undefined &&
			a['house_number'] !== null &&
			!isCleanNonEmptyString(a['house_number'])
		) {
			issues.push({ path: '/address/house_number', rule: 'pattern' });
		}
	}

	if (rec['geo'] !== undefined && rec['geo'] !== null) {
		const geo = rec['geo'];
		if (typeof geo !== 'object' || Array.isArray(geo)) {
			issues.push({ path: '/geo', rule: 'type' });
		} else {
			const g = geo as Record<string, unknown>;
			if (
				typeof g['latitude'] !== 'number' ||
				!Number.isFinite(g['latitude']) ||
				g['latitude'] < -90 ||
				g['latitude'] > 90
			) {
				issues.push({ path: '/geo/latitude', rule: 'range' });
			}
			if (
				typeof g['longitude'] !== 'number' ||
				!Number.isFinite(g['longitude']) ||
				g['longitude'] < -180 ||
				g['longitude'] > 180
			) {
				issues.push({ path: '/geo/longitude', rule: 'range' });
			}
		}
	}

	if (rec['contacts'] !== undefined) {
		const contacts = rec['contacts'];
		if (typeof contacts !== 'object' || contacts === null || Array.isArray(contacts)) {
			issues.push({ path: '/contacts', rule: 'type' });
		} else {
			const c = contacts as Record<string, unknown>;
			if (c['phone'] !== undefined && c['phone'] !== null && !isCleanNonEmptyString(c['phone'])) {
				issues.push({ path: '/contacts/phone', rule: 'pattern' });
			}
			if (
				c['email'] !== undefined &&
				c['email'] !== null &&
				(typeof c['email'] !== 'string' || hasControlChar(c['email']) || !EMAIL.test(c['email']))
			) {
				issues.push({ path: '/contacts/email', rule: 'pattern' });
			}
			if (c['website'] !== undefined && c['website'] !== null && !isValidHttpUrl(c['website'])) {
				issues.push({ path: '/contacts/website', rule: 'uri' });
			}
		}
	}

	if (issues.length > 0) {
		return { valid: false, issues: issues.slice(0, 10) };
	}

	return { valid: true, record: rec as unknown as ProviderRecord };
}
