import { Actor } from 'apify';
import { Effect } from 'effect';
import { DEFAULT_ACTOR_INPUT, type JobsCzActorInput, parseActorInputEffect } from './contracts.ts';
import { runJobsCzScrapeEffect } from './orchestrator.ts';

interface PersistedSeenIdsRecord {
	readonly updatedAt: string;
	readonly ids: readonly string[];
}

export function resolveActorRuntimeInput(
	input: JobsCzActorInput,
	isAtHome: boolean,
): JobsCzActorInput {
	return isAtHome ? { ...input, enablePayPerEvent: true } : input;
}

export async function runApifyActor(): Promise<void> {
	await Actor.init();

	try {
		const rawInput = (await Actor.getInput<unknown>()) ?? DEFAULT_ACTOR_INPUT;
		const validatedInput = resolveActorRuntimeInput(
			await Effect.runPromise(parseActorInputEffect(rawInput)),
			Actor.isAtHome(),
		);

		let initialSeenJobIds: readonly string[] = [];
		let dedupStore: Awaited<ReturnType<typeof Actor.openKeyValueStore>> | null = null;

		if (validatedInput.deduplicateAcrossRuns) {
			dedupStore = await Actor.openKeyValueStore(validatedInput.deduplicationStoreName);
			const existing = await dedupStore.getValue<PersistedSeenIdsRecord>('SEEN_JOB_IDS');
			if (existing && Array.isArray(existing.ids)) {
				initialSeenJobIds = existing.ids;
			}
		}

		const proxyConfiguration = validatedInput.proxyConfiguration.useApifyProxy
			? await Actor.createProxyConfiguration({
					groups: validatedInput.proxyConfiguration.apifyProxyGroups
						? [...validatedInput.proxyConfiguration.apifyProxyGroups]
						: undefined,
					countryCode: validatedInput.proxyConfiguration.apifyProxyCountry,
				})
			: validatedInput.proxyConfiguration.proxyUrls?.length
				? await Actor.createProxyConfiguration({
						proxyUrls: [...validatedInput.proxyConfiguration.proxyUrls],
					})
				: undefined;

		const result = await Effect.runPromise(
			runJobsCzScrapeEffect(validatedInput, {
				mode: 'live',
				initialSeenJobIds,
				proxyConfiguration,
				externalCharge: async (eventName, count) => {
					if (!Actor.isAtHome()) {
						return { chargedCount: count, eventChargeLimitReached: false };
					}
					const chargeResult = await Actor.charge({ eventName, count });
					return {
						chargedCount: chargeResult.chargedCount ?? count,
						eventChargeLimitReached: chargeResult.eventChargeLimitReached,
					};
				},
				onRecord: async (record) => {
					await Actor.pushData(record);
				},
			}),
		);

		if (dedupStore) {
			const updatedIds = Array.from(
				new Set([...initialSeenJobIds, ...result.records.map((r) => r.jobId)]),
			).slice(-50_000);
			await dedupStore.setValue('SEEN_JOB_IDS', {
				updatedAt: new Date().toISOString(),
				ids: updatedIds,
			} satisfies PersistedSeenIdsRecord);
		}

		await Actor.setValue('RUN_SUMMARY', result.telemetry);
		await Actor.exit(
			`Completed Jobs.cz run ${result.telemetry.runId}: extracted ${result.telemetry.jobsExtracted} listings.`,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await Actor.fail(`Jobs.cz Actor failed: ${message}`);
	}
}
