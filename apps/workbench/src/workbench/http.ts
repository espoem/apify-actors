function formatRequestLabel(res: Response): string {
	if (!res.url) return '';
	try {
		return ` for ${new URL(res.url).pathname}`;
	} catch {
		return ` for ${res.url}`;
	}
}

export async function readJsonResponse<T>(res: Response): Promise<T> {
	const raw = await res.text();
	const trimmed = raw.trim();
	const target = formatRequestLabel(res);

	let parsed: unknown = null;
	if (trimmed.length > 0) {
		try {
			parsed = JSON.parse(trimmed) as unknown;
		} catch {
			if (!res.ok) {
				throw new Error(`Request failed (${res.status})${target}: ${trimmed.slice(0, 160)}`);
			}
			throw new Error(`Invalid JSON response (${res.status})${target}: ${trimmed.slice(0, 160)}`);
		}
	}

	if (!res.ok) {
		const errorMessage =
			parsed &&
			typeof parsed === 'object' &&
			'error' in parsed &&
			typeof (parsed as { error?: unknown }).error === 'string'
				? (parsed as { error: string }).error
				: `Request failed (${res.status}${res.statusText ? ` ${res.statusText}` : ''})${target}`;
		throw new Error(errorMessage);
	}

	if (parsed === null) {
		throw new Error(`Empty JSON response from server (${res.status})${target}`);
	}

	return parsed as T;
}
