interface IconProps {
	readonly class?: string;
}

const baseProps = {
	fill: 'none',
	stroke: 'currentColor',
	'stroke-width': '2',
	'stroke-linecap': 'round' as const,
	'stroke-linejoin': 'round' as const,
	'aria-hidden': 'true' as const,
};

export function IconSliders(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<line x1="21" x2="14" y1="4" y2="4" />
			<line x1="10" x2="3" y1="4" y2="4" />
			<line x1="21" x2="12" y1="12" y2="12" />
			<line x1="8" x2="3" y1="12" y2="12" />
			<line x1="21" x2="16" y1="20" y2="20" />
			<line x1="12" x2="3" y1="20" y2="20" />
			<line x1="14" x2="14" y1="2" y2="6" />
			<line x1="8" x2="8" y1="10" y2="14" />
			<line x1="16" x2="16" y1="18" y2="22" />
		</svg>
	);
}

export function IconDatabase(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<ellipse cx="12" cy="5" rx="9" ry="3" />
			<path d="M3 5v14a9 3 0 0 0 18 0V5" />
			<path d="M3 12a9 3 0 0 0 18 0" />
		</svg>
	);
}

export function IconPalette(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
			<circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
			<circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
			<circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
			<path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
		</svg>
	);
}

export function IconCode(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<polyline points="16 18 22 12 16 6" />
			<polyline points="8 6 2 12 8 18" />
		</svg>
	);
}

export function IconGitBranch(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<line x1="6" x2="6" y1="3" y2="15" />
			<circle cx="18" cy="6" r="3" />
			<circle cx="6" cy="18" r="3" />
			<path d="M18 9a9 9 0 0 1-9 9" />
		</svg>
	);
}

export function IconBook(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
			<path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
		</svg>
	);
}

export function IconPlay(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<polygon points="6 3 20 12 6 21 6 3" />
		</svg>
	);
}

export function IconArrowRight(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M5 12h14" />
			<path d="m12 5 7 7-7 7" />
		</svg>
	);
}

export function IconRotateCcw(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
			<path d="M3 3v5h5" />
		</svg>
	);
}

export function IconShieldCheck(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
			<path d="m9 12 2 2 4-4" />
		</svg>
	);
}

export function IconDownload(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
			<polyline points="7 10 12 15 17 10" />
			<line x1="12" x2="12" y1="15" y2="3" />
		</svg>
	);
}

export function IconSearch(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<circle cx="11" cy="11" r="8" />
			<path d="m21 21-4.3-4.3" />
		</svg>
	);
}

export function IconTrash(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M3 6h18" />
			<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
			<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
		</svg>
	);
}

export function IconX(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-4 h-4'} {...baseProps}>
			<path d="M18 6 6 18" />
			<path d="m6 6 12 12" />
		</svg>
	);
}

export function IconExternalLink(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M15 3h6v6" />
			<path d="M10 14 21 3" />
			<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
		</svg>
	);
}

export function IconCheck(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3.5 h-3.5'} {...baseProps}>
			<path d="M20 6 9 17l-5-5" />
		</svg>
	);
}

export function IconArrowUpDown(props: IconProps) {
	return (
		<svg viewBox="0 0 24 24" class={props.class ?? 'w-3 h-3'} {...baseProps}>
			<path d="m21 16-4 4-4-4" />
			<path d="M17 20V4" />
			<path d="m3 8 4-4 4 4" />
			<path d="M7 4v16" />
		</svg>
	);
}
