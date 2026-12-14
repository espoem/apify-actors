import type { CheerioAPI } from 'cheerio';

export type Selection = ReturnType<CheerioAPI>;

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

/** The `dd` that follows a `dt` reading `term`: how EMA pairs a caption with its value. */
export function definition($: CheerioAPI, term: string): Selection {
	return firstLabelled($, 'dt', term)?.next('dd') ?? $([]);
}

export function definitionOnce($: CheerioAPI, term: string): string {
	const wanted = normalizeLabel(term);
	const values = new Set(
		$('dt')
			.filter((_, element) => normalizeLabel($(element).text()) === wanted)
			.map((_, element) => squash($(element).next('dd').text()))
			.get(),
	);
	return values.size === 1 ? ([...values][0] ?? '') : '';
}

export function textOf(element: Selection): string {
	return squash(element.first().text());
}

export function listItems($: CheerioAPI, element: Selection): string[] {
	return element
		.find('li')
		.map((_, item) => squash($(item).text()))
		.get()
		.filter((item) => item !== '');
}

export function setIfPresent(target: Record<string, unknown>, key: string, value: string): void {
	if (value !== '') {
		target[key] = value;
	}
}
