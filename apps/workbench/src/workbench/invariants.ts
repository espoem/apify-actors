// Pure finite-state transition guards shared directly by apps/workbench/src/workbench/state.ts
// AND formally model-checked by ./specs/multiActorSwitch.tla.ts (`bun --filter @espoem/jobs-cz-workbench verify:tla`).

export const PZR_PAGINATION_CEILING = 5050;

export function shouldResetOnActorSwitch(currentActor: string, targetActor: string): boolean {
	return currentActor !== targetActor;
}

export function canStartScrapeRun(hasJsonParseError: boolean, isRunning: boolean): boolean {
	return !hasJsonParseError && !isRunning;
}

export function canOpenRecordInspector(recordCount: number): boolean {
	return recordCount > 0;
}

export function canApplyActorScopedUpdate(activeActor: string, eventActor: string): boolean {
	return activeActor === eventActor;
}

export function isCleanActorSwitchPostState(
	executionIsIdle: boolean,
	inspectorIsClosed: boolean,
	jsonErrorIsNull: boolean,
	previewMatchesActiveActor: boolean,
	recordCount: number,
): boolean {
	return (
		executionIsIdle &&
		inspectorIsClosed &&
		jsonErrorIsNull &&
		previewMatchesActiveActor &&
		recordCount === 0
	);
}

export function exceedsPzrPaginationCeiling(
	estimatedNumFound: number,
	partitionByRegion: boolean,
): boolean {
	return !partitionByRegion && estimatedNumFound > PZR_PAGINATION_CEILING;
}
