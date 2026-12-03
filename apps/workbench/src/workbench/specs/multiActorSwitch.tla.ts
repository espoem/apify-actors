// Formal TLA+ model directly verifying production multi-actor switch guards from ../invariants.ts.
// Run via: bun --filter @espoem/jobs-cz-workbench verify:tla

import {
	canApplyActorScopedUpdate,
	canOpenRecordInspector,
	canStartScrapeRun,
	isCleanActorSwitchPostState,
	shouldResetOnActorSwitch,
} from '../invariants.ts';

const ACTOR_JOBS_CZ = 'jobs-cz';
const ACTOR_PZR = 'prace-za-rohem';

const EXEC_IDLE = 'idle';
const EXEC_RUNNING = 'running';
const EXEC_SUCCEEDED = 'succeeded';
const EXEC_FAILED = 'failed';

let activeActor = ACTOR_JOBS_CZ;
let executionStatus = EXEC_IDLE;
let inspectorOpen = false;
let inspectorOwnerActor = ACTOR_JOBS_CZ;
let hasJsonParseError = false;
let previewActor = ACTOR_JOBS_CZ;
let recordCount = 0;
let recordOwnerActor = ACTOR_JOBS_CZ;
let lastSwitchClean = true;

export function setJsonParseError(): void {
	if (!hasJsonParseError) {
		hasJsonParseError = true;
	}
}

export function clearJsonParseError(): void {
	if (hasJsonParseError) {
		hasJsonParseError = false;
	}
}

export function startRun(): void {
	if (canStartScrapeRun(hasJsonParseError, executionStatus === EXEC_RUNNING)) {
		executionStatus = EXEC_RUNNING;
	}
}

export function finishRunSucceededForJobsCz(): void {
	if (executionStatus === EXEC_RUNNING && canApplyActorScopedUpdate(activeActor, ACTOR_JOBS_CZ)) {
		executionStatus = EXEC_SUCCEEDED;
		recordCount = 2;
		recordOwnerActor = ACTOR_JOBS_CZ;
	}
}

export function finishRunSucceededForPzr(): void {
	if (executionStatus === EXEC_RUNNING && canApplyActorScopedUpdate(activeActor, ACTOR_PZR)) {
		executionStatus = EXEC_SUCCEEDED;
		recordCount = 2;
		recordOwnerActor = ACTOR_PZR;
	}
}

export function finishRunFailed(): void {
	if (executionStatus === EXEC_RUNNING) {
		executionStatus = EXEC_FAILED;
	}
}

export function openInspector(): void {
	if (!inspectorOpen && canOpenRecordInspector(recordCount)) {
		inspectorOpen = true;
		inspectorOwnerActor = recordOwnerActor;
	}
}

export function closeInspector(): void {
	if (inspectorOpen) {
		inspectorOpen = false;
	}
}

export function applyPreviewForJobsCz(): void {
	if (canApplyActorScopedUpdate(activeActor, ACTOR_JOBS_CZ)) {
		previewActor = ACTOR_JOBS_CZ;
	}
}

export function applyPreviewForPzr(): void {
	if (canApplyActorScopedUpdate(activeActor, ACTOR_PZR)) {
		previewActor = ACTOR_PZR;
	}
}

export function switchToPraceZaRohem(): void {
	if (shouldResetOnActorSwitch(activeActor, ACTOR_PZR)) {
		activeActor = ACTOR_PZR;
		executionStatus = EXEC_IDLE;
		inspectorOpen = false;
		inspectorOwnerActor = ACTOR_PZR;
		hasJsonParseError = false;
		previewActor = ACTOR_PZR;
		recordCount = 0;
		recordOwnerActor = ACTOR_PZR;
		lastSwitchClean = isCleanActorSwitchPostState(
			executionStatus === EXEC_IDLE,
			!inspectorOpen,
			!hasJsonParseError,
			previewActor === activeActor,
			recordCount,
		);
	}
}

export function switchToJobsCz(): void {
	if (shouldResetOnActorSwitch(activeActor, ACTOR_JOBS_CZ)) {
		activeActor = ACTOR_JOBS_CZ;
		executionStatus = EXEC_IDLE;
		inspectorOpen = false;
		inspectorOwnerActor = ACTOR_JOBS_CZ;
		hasJsonParseError = false;
		previewActor = ACTOR_JOBS_CZ;
		recordCount = 0;
		recordOwnerActor = ACTOR_JOBS_CZ;
		lastSwitchClean = isCleanActorSwitchPostState(
			executionStatus === EXEC_IDLE,
			!inspectorOpen,
			!hasJsonParseError,
			previewActor === activeActor,
			recordCount,
		);
	}
}

export const invNoCrossActorRecords = (): boolean =>
	recordCount === 0 || recordOwnerActor === activeActor;

export const invNoCrossActorPreview = (): boolean => previewActor === activeActor;

export const invNoCrossActorInspector = (): boolean =>
	!inspectorOpen || inspectorOwnerActor === activeActor;

export const invInspectorClosedWhenNoRecords = (): boolean => !inspectorOpen || recordCount > 0;

export const invSwitchAlwaysClean = (): boolean => lastSwitchClean;
