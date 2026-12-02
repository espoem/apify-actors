import { useQuery } from '@tanstack/solid-query';
import mermaid from 'mermaid';
import { readJsonResponse } from '../http.ts';
import {
	Errored,
	For,
	Loading,
	Match,
	Show,
	Switch,
	createEffect,
	createMemo,
	createSignal,
} from 'solid-js';
import type { DocSlug } from '../state.ts';

interface DocsViewProps {
	readonly mode: 'architecture' | 'docs';
	readonly activeDocSlug: DocSlug;
	readonly posture: 'light' | 'dark';
	readonly onSelectSlug: (slug: DocSlug) => void;
}

interface DocPayload {
	readonly slug: string;
	readonly title: string;
	readonly content: string;
}

type MarkdownBlock =
	| { readonly kind: 'heading'; readonly level: number; readonly text: string }
	| { readonly kind: 'hr' }
	| { readonly kind: 'mermaid'; readonly code: string }
	| { readonly kind: 'code'; readonly lang: string; readonly code: string }
	| {
			readonly kind: 'table';
			readonly headers: readonly string[];
			readonly rows: readonly (readonly string[])[];
	  }
	| { readonly kind: 'list'; readonly items: readonly string[] }
	| { readonly kind: 'paragraph'; readonly text: string };

type InlineToken =
	| { readonly kind: 'text'; readonly value: string }
	| { readonly kind: 'code'; readonly value: string }
	| { readonly kind: 'bold'; readonly value: string };

const DOC_TABS: readonly { readonly slug: DocSlug; readonly label: string }[] = [
	{ slug: 'setup', label: 'Apify Setup Guide' },
	{ slug: 'runbook', label: 'Operations Runbook' },
	{ slug: 'security', label: 'Security & STRIDE' },
	{ slug: 'agents', label: 'AGENTS.md Governance' },
];

async function fetchDoc(slug: string): Promise<DocPayload> {
	const res = await fetch(`/api/docs/${encodeURIComponent(slug)}`);
	return readJsonResponse<DocPayload>(res);
}

function splitTableRow(line: string): string[] {
	return line
		.trim()
		.replace(/^\|/, '')
		.replace(/\|$/, '')
		.split('|')
		.map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
	const trimmed = line.trim();
	return trimmed.startsWith('|') && /^\|[\s:|-]+\|?$/.test(trimmed);
}

function tokenizeInline(text: string): readonly InlineToken[] {
	const tokens: InlineToken[] = [];
	const pattern = /`([^`]+)`|\*\*([^*]+)\*\*/g;
	let lastIndex = 0;
	let match = pattern.exec(text);
	while (match !== null) {
		if (match.index > lastIndex) {
			tokens.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
		}
		if (match[1] !== undefined) {
			tokens.push({ kind: 'code', value: match[1] });
		} else if (match[2] !== undefined) {
			tokens.push({ kind: 'bold', value: match[2] });
		}
		lastIndex = match.index + match[0].length;
		match = pattern.exec(text);
	}
	if (lastIndex < text.length) {
		tokens.push({ kind: 'text', value: text.slice(lastIndex) });
	}
	return tokens;
}

function InlineText(props: { readonly text: string; readonly allowBold?: boolean }) {
	const tokens = createMemo(() => tokenizeInline(props.text));
	return (
		<For each={tokens()}>
			{(token) => (
				<Switch>
					<Match when={token.kind === 'code'}>
						<code
							class="px-1.5 py-0.5 text-[12px] font-mono border"
							style={{
								'background-color': 'var(--wb-surface-subtle)',
								'border-color': 'var(--wb-border)',
								'border-radius': '4px',
								color: 'var(--wb-ink)',
							}}
						>
							{token.value}
						</code>
					</Match>
					<Match when={token.kind === 'bold'}>
						<strong class="font-semibold" style={{ color: 'var(--wb-ink)' }}>
							{props.allowBold !== false ? (
								<InlineText text={token.value} allowBold={false} />
							) : (
								token.value
							)}
						</strong>
					</Match>
					<Match when={token.kind === 'text'}>{token.value}</Match>
				</Switch>
			)}
		</For>
	);
}

function parseMarkdownBlocks(markdown: string): readonly MarkdownBlock[] {
	const lines = markdown.split('\n');
	const blocks: MarkdownBlock[] = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i] ?? '';
		const trimmed = line.trim();

		if (!trimmed) {
			i += 1;
			continue;
		}

		if (/^---+$/.test(trimmed)) {
			blocks.push({ kind: 'hr' });
			i += 1;
			continue;
		}

		if (trimmed.startsWith('```')) {
			const lang = trimmed.slice(3).trim().toLowerCase();
			const codeLines: string[] = [];
			i += 1;
			while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
				codeLines.push(lines[i] ?? '');
				i += 1;
			}
			i += 1;
			const code = codeLines.join('\n');
			blocks.push(lang === 'mermaid' ? { kind: 'mermaid', code } : { kind: 'code', lang, code });
			continue;
		}

		if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
			const headers = splitTableRow(trimmed);
			i += 2;
			const rows: string[][] = [];
			while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
				rows.push(splitTableRow(lines[i] ?? ''));
				i += 1;
			}
			blocks.push({ kind: 'table', headers, rows });
			continue;
		}

		const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
		if (headingMatch) {
			blocks.push({
				kind: 'heading',
				level: headingMatch[1]?.length ?? 2,
				text: headingMatch[2] ?? '',
			});
			i += 1;
			continue;
		}

		if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length) {
				const cur = (lines[i] ?? '').trim();
				if (!/^[-*]\s+/.test(cur) && !/^\d+\.\s+/.test(cur)) break;
				items.push(cur.replace(/^([-*]|\d+\.)\s+/, ''));
				i += 1;
			}
			blocks.push({ kind: 'list', items });
			continue;
		}

		const paraLines: string[] = [];
		while (i < lines.length) {
			const cur = (lines[i] ?? '').trim();
			if (
				!cur ||
				cur.startsWith('#') ||
				cur.startsWith('```') ||
				cur.startsWith('|') ||
				/^---+$/.test(cur) ||
				/^[-*]\s+/.test(cur)
			) {
				break;
			}
			paraLines.push(cur);
			i += 1;
		}
		blocks.push({ kind: 'paragraph', text: paraLines.join(' ') });
	}

	return blocks;
}

function MermaidDiagram(props: {
	readonly code: string;
	readonly posture: 'light' | 'dark';
	readonly idSuffix: number;
}) {
	let hostRef: HTMLDivElement | undefined;
	const [error, setError] = createSignal<string | null>(null);

	createEffect(
		() => ({ code: props.code, posture: props.posture, suffix: props.idSuffix }),
		({ code, posture, suffix }) => {
			let cancelled = false;
			setError(null);
			mermaid.initialize({
				startOnLoad: false,
				theme: posture === 'dark' ? 'dark' : 'neutral',
				securityLevel: 'strict',
				flowchart: { htmlLabels: false },
			});

			const diagramId = `mmd-${suffix}-${Math.random().toString(36).slice(2, 8)}`;
			void mermaid
				.render(diagramId, code)
				.then(({ svg }) => {
					if (cancelled || !hostRef) return;
					const domParser = new DOMParser();
					const xmlDoc = domParser.parseFromString(svg, 'image/svg+xml');
					const hasParserError = xmlDoc.querySelector('parsererror') !== null;
					const xmlSvg =
						!hasParserError && xmlDoc.documentElement?.nodeName.toLowerCase() === 'svg'
							? xmlDoc.documentElement
							: null;
					const svgNode =
						xmlSvg ?? domParser.parseFromString(svg, 'text/html').querySelector('svg');
					if (svgNode) {
						hostRef.replaceChildren(document.importNode(svgNode, true));
					} else {
						hostRef.replaceChildren();
						setError('Diagram rendered an invalid or empty SVG.');
					}
				})
				.catch((err: unknown) => {
					if (!cancelled) {
						setError(err instanceof Error ? err.message : 'Diagram render error');
					}
				});

			return () => {
				cancelled = true;
			};
		},
	);

	return (
		<div
			class="p-4 border overflow-x-auto"
			style={{
				'background-color': 'var(--wb-surface-subtle)',
				'border-color': 'var(--wb-border)',
				'border-radius': 'var(--wb-radius)',
			}}
		>
			<Show
				when={!error()}
				fallback={
					<div class="space-y-2">
						<p class="text-[12px] font-medium" style={{ color: 'var(--wb-danger)' }}>
							Mermaid preview fallback: {error()}
						</p>
						<pre class="text-[11px] font-mono overflow-x-auto" style={{ color: 'var(--wb-ink)' }}>
							{props.code}
						</pre>
					</div>
				}
			>
				<div ref={(el) => (hostRef = el)} class="min-w-[320px] flex justify-center" />
			</Show>
		</div>
	);
}

function DocArticleContent(props: { readonly slug: string; readonly posture: 'light' | 'dark' }) {
	const docQuery = useQuery(() => ({
		queryKey: ['doc', props.slug],
		queryFn: () => fetchDoc(props.slug),
		staleTime: 60_000,
	}));

	const blocks = createMemo(() => parseMarkdownBlocks(docQuery.data?.content ?? ''));

	return (
		<article
			class="p-6 lg:p-8 border space-y-4"
			style={{
				'background-color': 'var(--wb-surface)',
				'border-color': 'var(--wb-border)',
				'border-radius': 'var(--wb-radius)',
			}}
		>
			<For each={blocks()}>
				{(block, idx) => (
					<Switch>
						<Match when={block.kind === 'hr'}>
							<hr class="my-2" style={{ 'border-color': 'var(--wb-border)' }} />
						</Match>

						<Match when={block.kind === 'heading' ? block : null}>
							{(heading) => (
								<Switch>
									<Match when={heading().level === 1}>
										<h2
											class="text-xl font-semibold pt-1"
											style={{
												'font-family': 'var(--wb-font-display)',
												color: 'var(--wb-ink)',
											}}
										>
											<InlineText text={heading().text} />
										</h2>
									</Match>
									<Match when={heading().level === 2}>
										<h3 class="text-[16px] font-semibold pt-2" style={{ color: 'var(--wb-ink)' }}>
											<InlineText text={heading().text} />
										</h3>
									</Match>
									<Match when={heading().level >= 3}>
										<h4 class="text-[14px] font-semibold pt-1" style={{ color: 'var(--wb-ink)' }}>
											<InlineText text={heading().text} />
										</h4>
									</Match>
								</Switch>
							)}
						</Match>

						<Match when={block.kind === 'table' ? block : null}>
							{(tableBlock) => (
								<div
									class="border overflow-x-auto"
									style={{
										'border-color': 'var(--wb-border)',
										'border-radius': 'var(--wb-radius)',
									}}
								>
									<table class="w-full text-left border-collapse text-[13px]">
										<thead>
											<tr
												class="border-b text-[11px] uppercase tracking-wider font-semibold"
												style={{
													'border-color': 'var(--wb-border)',
													'background-color': 'var(--wb-surface-subtle)',
													color: 'var(--wb-ink-muted)',
												}}
											>
												<For each={tableBlock().headers}>
													{(header) => <th class="py-2.5 px-3.5">{header}</th>}
												</For>
											</tr>
										</thead>
										<tbody class="divide-y" style={{ 'border-color': 'var(--wb-border)' }}>
											<For each={tableBlock().rows}>
												{(row) => (
													<tr style={{ 'border-color': 'var(--wb-border)' }}>
														<For each={row}>
															{(cell) => (
																<td
																	class="py-2.5 px-3.5 align-top leading-relaxed"
																	style={{ color: 'var(--wb-ink)' }}
																>
																	<InlineText text={cell} />
																</td>
															)}
														</For>
													</tr>
												)}
											</For>
										</tbody>
									</table>
								</div>
							)}
						</Match>

						<Match when={block.kind === 'mermaid' ? block : null}>
							{(mmd) => (
								<MermaidDiagram code={mmd().code} posture={props.posture} idSuffix={idx()} />
							)}
						</Match>

						<Match when={block.kind === 'code' ? block : null}>
							{(code) => (
								<pre
									class="p-4 text-[12px] font-mono whitespace-pre overflow-x-auto border leading-relaxed"
									style={{
										'background-color': 'var(--wb-surface-subtle)',
										'border-color': 'var(--wb-border)',
										'border-radius': '4px',
										color: 'var(--wb-ink)',
									}}
								>
									{code().code}
								</pre>
							)}
						</Match>

						<Match when={block.kind === 'list' ? block : null}>
							{(list) => (
								<ul
									class="list-disc pl-6 space-y-1.5 text-[14px] leading-relaxed"
									style={{ color: 'var(--wb-ink)' }}
								>
									<For each={list().items}>
										{(item) => (
											<li>
												<InlineText text={item} />
											</li>
										)}
									</For>
								</ul>
							)}
						</Match>

						<Match when={block.kind === 'paragraph' ? block : null}>
							{(para) => (
								<p class="text-[14px] leading-relaxed" style={{ color: 'var(--wb-ink)' }}>
									<InlineText text={para().text} />
								</p>
							)}
						</Match>
					</Switch>
				)}
			</For>
		</article>
	);
}

export function DocsView(props: DocsViewProps) {
	const currentSlug = () => (props.mode === 'architecture' ? 'architecture' : props.activeDocSlug);

	return (
		<div class="p-6 lg:p-8 max-w-[1120px] mx-auto space-y-6">
			<div class="flex flex-wrap items-end justify-between gap-4">
				<div class="space-y-1">
					<h1
						class="text-2xl font-semibold tracking-tight"
						style={{ 'font-family': 'var(--wb-font-display)', color: 'var(--wb-ink)' }}
					>
						{props.mode === 'architecture'
							? 'Architecture & Mermaid Diagrams'
							: 'Apify Setup, Operations Runbook & Governance'}
					</h1>
					<p class="text-[14px]" style={{ color: 'var(--wb-ink-muted)' }}>
						Rendered live from versioned Markdown files via TanStack Solid Query v6 so documentation
						stays synchronized with the codebase.
					</p>
				</div>

				<Show when={props.mode === 'docs'}>
					<div class="flex flex-wrap items-center gap-1.5">
						<For each={DOC_TABS}>
							{(tab) => {
								const active = () => props.activeDocSlug === tab.slug;
								return (
									<button
										type="button"
										onClick={() => props.onSelectSlug(tab.slug)}
										class="px-3 py-1.5 text-[12px] font-medium border cursor-pointer"
										style={{
											'border-radius': 'var(--wb-radius)',
											'background-color': active() ? 'var(--wb-accent-soft)' : 'var(--wb-surface)',
											'border-color': active() ? 'var(--wb-accent)' : 'var(--wb-border)',
											color: active() ? 'var(--wb-accent)' : 'var(--wb-ink)',
										}}
									>
										{tab.label}
									</button>
								);
							}}
						</For>
					</div>
				</Show>
			</div>

			<Errored
				fallback={(err, reset) => (
					<div
						class="p-5 border text-[13px] flex items-center justify-between gap-3"
						style={{
							'background-color': 'var(--wb-surface)',
							'border-color': 'var(--wb-danger)',
							color: 'var(--wb-danger)',
							'border-radius': 'var(--wb-radius)',
						}}
					>
						<span>{err instanceof Error ? err.message : 'Unable to load documentation.'}</span>
						<button
							type="button"
							onClick={() => reset()}
							class="px-3 py-1 border text-[12px] font-medium cursor-pointer"
							style={{
								'border-color': 'var(--wb-border)',
								color: 'var(--wb-ink)',
								'border-radius': '4px',
							}}
						>
							Retry
						</button>
					</div>
				)}
			>
				<Loading
					fallback={
						<div
							class="p-6 border text-[13px] font-mono"
							style={{
								'background-color': 'var(--wb-surface)',
								'border-color': 'var(--wb-border)',
								'border-radius': 'var(--wb-radius)',
								color: 'var(--wb-ink-muted)',
							}}
						>
							Loading documentation...
						</div>
					}
				>
					<DocArticleContent slug={currentSlug()} posture={props.posture} />
				</Loading>
			</Errored>
		</div>
	);
}
