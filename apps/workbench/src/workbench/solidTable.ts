import {
	type RowData,
	type Table,
	type TableFeatures,
	type TableOptions,
	type TableState,
	constructTable,
} from '@tanstack/table-core';
import { createEffect, createMemo, createSignal, untrack } from 'solid-js';

type Solid2Reactivity = NonNullable<TableFeatures['coreReactivityFeature']>;

/**
 * SolidJS 2.0 native reactivity bridge for TanStack Table v9 (`@tanstack/table-core`).
 * Connects table-core atoms directly to Solid 2.0 `createSignal` and `createMemo`,
 * avoiding any Solid 1.x shims and preventing owned-scope write or untracked-read diagnostics.
 */
export function createSolid2Reactivity(): Solid2Reactivity {
	let constructing = true;
	const pendingWrites: (() => void)[] = [];

	const reactivity = {
		createOptionsStore: true,
		wrapExternalAtoms: false,
		schedule: (fn: () => void) => queueMicrotask(fn),
		createReadonlyAtom: <T>(fn: () => T) => {
			const memo = createMemo(() => fn());
			return Object.assign(memo, {
				get: () => memo(),
				subscribe: () => ({ unsubscribe: () => {} }),
			});
		},
		createWritableAtom: <T>(initialValue: T) => {
			let bootstrapValue = initialValue;
			const [sig, setSig] = createSignal<T>(initialValue as never);
			return Object.assign(sig, {
				get: () => (constructing ? bootstrapValue : sig()),
				set: (updater: T | ((prev: T) => T)) => {
					if (constructing) {
						bootstrapValue =
							typeof updater === 'function' ? (updater as (p: T) => T)(bootstrapValue) : updater;
						pendingWrites.push(() => setSig(() => bootstrapValue));
					} else if (typeof updater === 'function') {
						setSig((prev) => (updater as (p: T) => T)(prev));
					} else {
						setSig(() => updater);
					}
				},
				subscribe: () => ({ unsubscribe: () => {} }),
			});
		},
		untrack,
		batch: <T>(fn: () => T) => fn(),
		finishConstruction: () => {
			constructing = false;
			if (pendingWrites.length > 0) {
				const writes = pendingWrites.splice(0);
				queueMicrotask(() => {
					for (const write of writes) write();
				});
			}
		},
	};

	return reactivity as unknown as Solid2Reactivity;
}

export function createSolid2Table<TFeatures extends TableFeatures, TData extends RowData>(
	getData: () => readonly TData[],
	getState: () => Partial<TableState<TFeatures>>,
	options: Omit<TableOptions<TFeatures, TData>, 'data' | 'state'>,
): Table<TFeatures, TData> {
	let prevData: readonly TData[] = [];
	let prevState: Partial<TableState<TFeatures>> = {};

	const table = untrack(() => {
		prevData = getData();
		prevState = getState();
		const initialOptions = {
			...options,
			data: [...prevData],
			initialState: prevState,
			state: prevState,
		} as unknown as TableOptions<TFeatures, TData>;
		const instance = constructTable<TFeatures, TData>(initialOptions);
		const reactivity = options.features?.coreReactivityFeature as unknown as
			| { finishConstruction?: () => void }
			| undefined;
		reactivity?.finishConstruction?.();
		return instance;
	});

	createEffect(
		() => ({ data: getData(), state: getState() }),
		({ data, state }) => {
			untrack(() => {
				const dataChanged = data !== prevData;
				const changedStateEntries = Object.entries(state).filter(
					([key, value]) => !Object.is(prevState[key as keyof TableState<TFeatures>], value),
				);
				if (!dataChanged && changedStateEntries.length === 0) return;

				prevData = data;
				prevState = state;

				table.setOptions(
					(prev) =>
						({
							...prev,
							...(dataChanged ? { data: [...data] } : {}),
							state: {
								...prev.state,
								...state,
							},
						}) as unknown as TableOptions<TFeatures, TData>,
				);

				if (changedStateEntries.length > 0) {
					const baseAtoms = (
						table as unknown as {
							baseAtoms?: Record<string, { set?: (value: unknown) => void }>;
						}
					).baseAtoms;
					if (baseAtoms) {
						for (const [key, value] of changedStateEntries) {
							baseAtoms[key]?.set?.(value);
						}
					}
				}
			});
		},
	);

	return table;
}
