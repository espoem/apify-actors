import * as cheerio from 'cheerio';
import { Effect } from 'effect';
import {
	MAX_SCRIPT_REDIRECTS,
	MAX_WIDGET_CACHE_ENTRIES,
	canFollowRedirectHop,
} from './invariants.ts';
import { FRIENDLY_USER_AGENT } from './rateLimiter.ts';
import { assertSafeTargetUrlEffect, isJobsCzBrandedSubdomain } from './security.ts';

const CAPYBARA_GRAPHQL_ENDPOINT = 'https://api.capybara.lmc.cz/api/graphql/widget';

const CAPYBARA_DETAIL_QUERY = `query DETAIL_QUERY($widgetId: ID!, $jobAdId: ID!, $host: String) {
  widget(id: $widgetId, host: $host, isNotLoggableToSessionLog: true) {
    jobAd(id: $jobAdId, isNotLoggableToSessionLog: true) {
      id
      title
      validFrom
      languageIso
      content {
        htmlContent
        sections {
          title
          text
        }
      }
      professionsObjects {
        label
      }
      fieldsObjects {
        label
      }
      locations {
        region
        district
        city
        cityPart
        street
        number
        orientationNumber
        latitude
        longitude
      }
      parameters {
        employmentTypesObjects {
          label
        }
        contractTypesObjects {
          label
        }
        requiredEducation
        requiredLanguages {
          language
          skill
        }
        benefitsObjects {
          label
        }
      }
      salary {
        min
        max
        period
        currency
      }
      employer {
        companyName
        contactCompanyName
        contact {
          titleBefore
          firstName
          middleName
          surname
          titleAfter
        }
        phone
        email
      }
      footer {
        companyName
        phone
        contact {
          firstName
          surname
        }
      }
    }
  }
}`;

export interface CapybaraMicrositeHint {
	readonly host: string;
	readonly jobId: string;
	readonly widgetName: string;
	readonly scriptUrls: readonly string[];
	readonly inlineConfig?: CapybaraWidgetConfig;
}

export interface CapybaraWidgetConfig {
	readonly widgetId: string;
	readonly apiKey: string;
	readonly replyPath?: string;
}

export interface CapybaraJobAdPayload {
	readonly id?: string;
	readonly title?: string | null;
	readonly validFrom?: string | null;
	readonly languageIso?: string | null;
	readonly content?: {
		readonly htmlContent?: string | null;
		readonly sections?: ReadonlyArray<{
			readonly title?: string | null;
			readonly text?: string | null;
		}> | null;
	} | null;
	readonly professionsObjects?: ReadonlyArray<{ readonly label?: string | null }> | null;
	readonly fieldsObjects?: ReadonlyArray<{ readonly label?: string | null }> | null;
	readonly locations?: ReadonlyArray<{
		readonly region?: string | null;
		readonly district?: string | null;
		readonly city?: string | null;
		readonly cityPart?: string | null;
		readonly street?: string | null;
		readonly number?: string | null;
		readonly orientationNumber?: string | null;
		readonly latitude?: string | number | null;
		readonly longitude?: string | number | null;
	}> | null;
	readonly parameters?: {
		readonly employmentTypesObjects?: ReadonlyArray<{ readonly label?: string | null }> | null;
		readonly contractTypesObjects?: ReadonlyArray<{ readonly label?: string | null }> | null;
		readonly requiredEducation?: string | null;
		readonly requiredLanguages?: ReadonlyArray<{
			readonly language?: string | null;
			readonly skill?: string | null;
		}> | null;
		readonly benefitsObjects?: ReadonlyArray<{ readonly label?: string | null }> | null;
	} | null;
	readonly salary?: {
		readonly min?: number | null;
		readonly max?: number | null;
		readonly period?: string | null;
		readonly currency?: string | null;
	} | null;
	readonly employer?: {
		readonly companyName?: string | null;
		readonly contactCompanyName?: string | null;
		readonly contact?: {
			readonly titleBefore?: string | null;
			readonly firstName?: string | null;
			readonly middleName?: string | null;
			readonly surname?: string | null;
			readonly titleAfter?: string | null;
		} | null;
		readonly phone?: string | null;
		readonly email?: string | null;
	} | null;
	readonly footer?: {
		readonly companyName?: string | null;
		readonly phone?: string | null;
		readonly contact?: {
			readonly firstName?: string | null;
			readonly surname?: string | null;
		} | null;
	} | null;
}

/**
 * Extracts inline Capybara widget config embedded via `WIDGET__.push({...})`
 * (used by single-page *.jobs.cz portals such as asseco.jobs.cz).
 */
function extractInlineCapybaraWidgetConfig(html: string): CapybaraWidgetConfig | null {
	const marker = 'WIDGET__.push(';
	const markerIdx = html.indexOf(marker);
	if (markerIdx < 0) return null;

	const openBraceIdx = html.indexOf('{', markerIdx + marker.length);
	if (openBraceIdx < 0 || openBraceIdx - markerIdx > 40) return null;

	let depth = 0;
	let inString = false;
	let escaped = false;
	let endIdx = -1;
	const maxScan = Math.min(html.length, openBraceIdx + 12_000);

	for (let i = openBraceIdx; i < maxScan; i += 1) {
		const ch = html[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (ch === '\\' && inString) {
			escaped = true;
			continue;
		}
		if (ch === '"') {
			inString = !inString;
			continue;
		}
		if (inString) continue;
		if (ch === '{') {
			depth += 1;
		} else if (ch === '}') {
			depth -= 1;
			if (depth === 0) {
				endIdx = i;
				break;
			}
		}
	}

	if (endIdx < 0) return null;

	try {
		const parsed: unknown = JSON.parse(html.slice(openBraceIdx, endIdx + 1));
		if (!parsed || typeof parsed !== 'object') return null;
		const obj = parsed as Record<string, unknown>;
		const widgetId =
			typeof obj.widgetId === 'string' ? obj.widgetId : typeof obj.id === 'string' ? obj.id : null;
		const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey : null;
		const replyPath = typeof obj.replyPath === 'string' ? obj.replyPath : undefined;
		if (!widgetId || !apiKey) return null;
		return { widgetId, apiKey, replyPath };
	} catch {
		return null;
	}
}

/**
 * Detects Alma Career / Capybara client-rendered career microsite shells on *.jobs.cz
 * (e.g. thermofisher.jobs.cz, manpower.jobs.cz, o2.jobs.cz, kdejinde.jobs.cz, asseco.jobs.cz).
 */
export function detectCapybaraMicrosite(
	html: string,
	pageUrl: string,
	preloadedDom?: cheerio.CheerioAPI,
): CapybaraMicrositeHint | null {
	if (!isJobsCzBrandedSubdomain(pageUrl)) return null;

	const parsed = new URL(pageUrl);
	const jobId = parsed.searchParams.get('id');
	if (!jobId || !/^\d{5,14}$/.test(jobId)) return null;

	// Tier A: Inline WIDGET__.push({...}) config (e.g., asseco.jobs.cz, #widget_container)
	const inlineConfig = extractInlineCapybaraWidgetConfig(html);
	if (inlineConfig) {
		return {
			host: parsed.hostname.toLowerCase(),
			jobId,
			widgetName: 'inline',
			scriptUrls: [],
			inlineConfig,
		};
	}

	// Fast-path guard avoids full Cheerio DOM parse when Capybara shell markers are absent
	if (!html.includes('vacancy-detail') && !html.includes('cp-loader--detail')) {
		return null;
	}

	// Tier B: External /assets/js/...script.min.js or react.min.js bundle with #vacancy-detail shell
	const $ = preloadedDom ?? cheerio.load(html);
	const detailRoot = $('#vacancy-detail, .cp-loader--detail').first();
	if (detailRoot.length === 0) return null;

	const widgetName =
		$('#vacancy-detail').attr('data-widget-name') ||
		$('#vacancy-detail').attr('data-widget') ||
		'main';

	const scriptUrls: string[] = [];
	const seen = new Set<string>();
	$('script[src]').each((_idx, el) => {
		const src = $(el).attr('src');
		if (!src) return;
		if (!/(?:script|react)\.min\.js/i.test(src)) return;
		try {
			const resolved = new URL(src, parsed.origin);
			if (resolved.origin !== parsed.origin) return;
			const href = resolved.toString();
			if (!seen.has(href)) {
				seen.add(href);
				scriptUrls.push(href);
			}
		} catch {
			// Ignore malformed script URLs
		}
	});

	if (scriptUrls.length === 0) return null;

	return {
		host: parsed.hostname.toLowerCase(),
		jobId,
		widgetName,
		scriptUrls,
	};
}

/**
 * Pure parser for the public `"widgets":{...}` JSON block embedded inside
 * Alma Career / Capybara career-page bundles.
 */
export function extractCapybaraWidgetConfig(
	scriptText: string,
	preferredWidgetName: string = 'main',
): CapybaraWidgetConfig | null {
	const anchor = '"widgets":{';
	const startIdx = scriptText.indexOf(anchor);
	if (startIdx < 0) return null;

	const openBraceIdx = startIdx + '"widgets":'.length;
	let depth = 0;
	let inString = false;
	let escaped = false;
	let endIdx = -1;
	const maxScan = Math.min(scriptText.length, openBraceIdx + 12_000);

	for (let i = openBraceIdx; i < maxScan; i += 1) {
		const ch = scriptText[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (ch === '\\' && inString) {
			escaped = true;
			continue;
		}
		if (ch === '"') {
			inString = !inString;
			continue;
		}
		if (inString) continue;
		if (ch === '{') {
			depth += 1;
		} else if (ch === '}') {
			depth -= 1;
			if (depth === 0) {
				endIdx = i;
				break;
			}
		}
	}

	if (endIdx < 0) return null;

	try {
		const parsed: unknown = JSON.parse(scriptText.slice(openBraceIdx, endIdx + 1));
		if (!parsed || typeof parsed !== 'object') return null;
		const map = parsed as Record<string, Record<string, unknown>>;

		const entries = Object.entries(map);
		const candidate =
			map[preferredWidgetName] ??
			entries.find(([k]) => k.startsWith(preferredWidgetName))?.[1] ??
			map.main ??
			entries[0]?.[1];

		if (!candidate) return null;
		const widgetId = typeof candidate.id === 'string' ? candidate.id : null;
		const apiKey = typeof candidate.apiKey === 'string' ? candidate.apiKey : null;
		const replyPath = typeof candidate.replyPath === 'string' ? candidate.replyPath : undefined;

		if (!widgetId || !apiKey) return null;
		return { widgetId, apiKey, replyPath };
	} catch {
		return null;
	}
}

const REDIRECT_STATUS_CODES = new Set([301, 302, 307, 308]);

async function fetchJobsCzScriptSafely(
	initialUrl: string,
	limiter: { acquireSlot: (host: string) => Effect.Effect<number> },
): Promise<string | null> {
	let currentUrl = initialUrl;

	for (let hop = 0; hop <= MAX_SCRIPT_REDIRECTS; hop += 1) {
		const safetyCheck = await Effect.runPromise(
			Effect.result(assertSafeTargetUrlEffect(currentUrl, { allowExternalHosts: false })),
		);
		if (safetyCheck._tag === 'Failure') return null;

		const safeUrl = safetyCheck.success;
		const targetHost = new URL(safeUrl).hostname;
		await Effect.runPromise(limiter.acquireSlot(targetHost));

		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 8_000);
		try {
			const res = await fetch(safeUrl, {
				method: 'GET',
				redirect: 'manual',
				signal: controller.signal,
				headers: {
					'User-Agent': FRIENDLY_USER_AGENT,
					Accept: 'application/javascript,text/javascript,*/*',
				},
			});

			if (REDIRECT_STATUS_CODES.has(res.status)) {
				const location = res.headers.get('location');
				if (!location || !canFollowRedirectHop(hop, MAX_SCRIPT_REDIRECTS)) return null;
				currentUrl = new URL(location, safeUrl).toString();
				continue;
			}

			if (!res.ok) return null;
			const contentLength = Number.parseInt(res.headers.get('content-length') ?? '0', 10);
			if (contentLength > 1_500_000) return null;
			return (await res.text()).slice(0, 1_500_000);
		} catch {
			return null;
		} finally {
			clearTimeout(timeout);
		}
	}

	return null;
}

function extractReactChunkUrls(loaderText: string, loaderUrl: string): readonly string[] {
	const matches = loaderText.match(/react\.[a-zA-Z0-9_-]+\.react\.min\.js/g);
	if (!matches || matches.length === 0) return [];
	const urls: string[] = [];
	const seen = new Set<string>();
	for (const chunkName of matches) {
		const resolved = loaderUrl.replace(/react\.min\.js/i, chunkName);
		if (resolved !== loaderUrl && !seen.has(resolved)) {
			seen.add(resolved);
			urls.push(resolved);
		}
	}
	return urls;
}

function scoreScriptPriority(url: string): number {
	if (url.includes('/common/')) return 2;
	if (/react\.min\.js/i.test(url)) return 1;
	return 0;
}

export async function fetchCapybaraJobAd(
	hint: CapybaraMicrositeHint,
	limiter: { acquireSlot: (host: string) => Effect.Effect<number> },
	widgetConfigCache?: Map<string, CapybaraWidgetConfig>,
): Promise<{ readonly jobAd: CapybaraJobAdPayload; readonly replyPath?: string } | null> {
	const cacheKey = `${hint.host}::${hint.widgetName}`;
	let config = hint.inlineConfig ?? widgetConfigCache?.get(cacheKey) ?? null;

	if (!config) {
		// Prioritize non-common script.min.js first, then react.min.js chunk loaders
		const orderedScripts = hint.scriptUrls.toSorted(
			(a, b) => scoreScriptPriority(a) - scoreScriptPriority(b),
		);

		const candidateUrls = orderedScripts.slice(0, 4);
		const fetched = new Set<string>();

		while (candidateUrls.length > 0 && fetched.size < 8) {
			const scriptUrl = candidateUrls.shift();
			if (!scriptUrl || fetched.has(scriptUrl)) continue;
			fetched.add(scriptUrl);

			const jsText = await fetchJobsCzScriptSafely(scriptUrl, limiter);
			if (!jsText) continue;
			const extracted = extractCapybaraWidgetConfig(jsText, hint.widgetName);
			if (extracted) {
				config = extracted;
				if (widgetConfigCache) {
					if (widgetConfigCache.size >= MAX_WIDGET_CACHE_ENTRIES) {
						widgetConfigCache.clear();
					}
					widgetConfigCache.set(cacheKey, extracted);
				}
				break;
			}

			if (/react\.min\.js/i.test(scriptUrl)) {
				for (const chunkUrl of extractReactChunkUrls(jsText, scriptUrl)) {
					if (!fetched.has(chunkUrl)) candidateUrls.push(chunkUrl);
				}
			}
		}
	}

	if (!config) return null;

	await Effect.runPromise(limiter.acquireSlot('api.capybara.lmc.cz'));
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 10_000);
	try {
		const res = await fetch(CAPYBARA_GRAPHQL_ENDPOINT, {
			method: 'POST',
			redirect: 'manual',
			signal: controller.signal,
			headers: {
				'User-Agent': FRIENDLY_USER_AGENT,
				'Content-Type': 'application/json',
				'X-API-KEY': config.apiKey,
				Origin: `https://${hint.host}`,
				Referer: `https://${hint.host}/`,
			},
			body: JSON.stringify({
				query: CAPYBARA_DETAIL_QUERY,
				variables: {
					widgetId: config.widgetId,
					jobAdId: hint.jobId,
					host: hint.host,
				},
			}),
		});
		if (!res.ok) return null;
		const json = (await res.json()) as {
			data?: { widget?: { jobAd?: CapybaraJobAdPayload | null } | null };
		};
		const jobAd = json?.data?.widget?.jobAd;
		if (!jobAd) return null;
		return { jobAd, replyPath: config.replyPath };
	} catch {
		return null;
	} finally {
		clearTimeout(timeout);
	}
}
