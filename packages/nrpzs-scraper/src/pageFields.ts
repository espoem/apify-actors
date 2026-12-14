import type { CheerioAPI } from 'cheerio';

export type Selection = ReturnType<CheerioAPI>;

/** Collapses every whitespace run (including NBSP) to one space and trims. */
export function squash(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

function normalizeLabel(text: string): string {
	return squash(text).replace(/:$/, '').toLowerCase();
}

function firstLabelled($: CheerioAPI, candidates: string, label: string): Selection | undefined {
	const wanted = normalizeLabel(label);
	const match = $(candidates)
		.filter((_, element) => normalizeLabel($(element).text()) === wanted)
		.first();
	return match.length > 0 ? match : undefined;
}

/** The `p` that follows a `label` reading `label`: how NRPZS pairs a caption with its value. */
export function labelled($: CheerioAPI, label: string): Selection {
	return firstLabelled($, 'label', label)?.next('p') ?? $([]);
}

/** Returns the value when every matching `label` on the page agrees on one value, else `''`. */
export function labelledOnce($: CheerioAPI, label: string): string {
	const wanted = normalizeLabel(label);
	const values = new Set(
		$('label')
			.filter((_, element) => normalizeLabel($(element).text()) === wanted)
			.map((_, element) => squash($(element).next('p').text()))
			.get(),
	);
	return values.size === 1 ? ([...values][0] ?? '') : '';
}

export function textOf(element: Selection): string {
	return squash(element.first().text());
}

export function setIfPresent(target: Record<string, unknown>, key: string, value: string): void {
	if (value !== '') {
		target[key] = value;
	}
}
