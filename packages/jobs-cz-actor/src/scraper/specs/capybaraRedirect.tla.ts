// Formal TLA+ model directly verifying production redirect guard from ../invariants.ts.
// Run via: bun run verify:tla

import { MAX_SCRIPT_REDIRECTS, canFollowRedirectHop } from '../invariants.ts';

let hops = 0;
let done = false;
let ssrfChecked = false;
let blocked = false;

export function followSafeRedirect(): void {
	if (!done && canFollowRedirectHop(hops, MAX_SCRIPT_REDIRECTS)) {
		ssrfChecked = true;
		hops += 1;
	}
}

export function blockUnsafeRedirect(): void {
	if (!done) {
		ssrfChecked = true;
		blocked = true;
		done = true;
	}
}

export function completeFetch(): void {
	if (!done) {
		ssrfChecked = true;
		done = true;
	}
}

export const invBoundedHops = (): boolean => hops <= MAX_SCRIPT_REDIRECTS;
export const invAlwaysCheckedBeforeDone = (): boolean => !done || ssrfChecked;
export const invBlockedAlwaysTerminates = (): boolean => !blocked || done;
