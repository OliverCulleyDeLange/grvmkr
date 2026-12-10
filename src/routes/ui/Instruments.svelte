<script lang="ts">
	import type { HitId, InstrumentId, InstrumentsUi, OnUiEvent } from '$lib';
	import { InstrumentEvent, WavRecorder } from '$lib';
	import { onDestroy } from 'svelte';
	import SampleTrimmer from './SampleTrimmer.svelte';

	let {
		ui,
		onEvent
	}: {
		ui: InstrumentsUi;
		onEvent: OnUiEvent;
	} = $props();

	type RecordingState = {
		instrumentId: InstrumentId;
		hitId: HitId;
		phase: 'requesting' | 'recording' | 'stopping';
	};

	let recording = $state<RecordingState | null>(null);
	let recordingError = $state<{ hitId: HitId; message: string } | null>(null);
	let elapsedSeconds = $state(0);
	let wavRecorder: WavRecorder | null = null;
	let mediaStream: MediaStream | null = null;
	let elapsedTimer: ReturnType<typeof setInterval> | null = null;
	let isDestroyed = false;
	let trimming = $state<{
		instrumentId: InstrumentId;
		hitId: HitId;
		fileName: string;
		label: string;
		sourceBlob?: Blob;
		autoSelectFirstTransient?: boolean;
		initialStartSeconds?: number;
		initialEndSeconds?: number;
	} | null>(null);

	function sampleLabel(instrumentId: InstrumentId, hitId: HitId) {
		const instrument = ui.instruments.find(({ id }) => id === instrumentId);
		const hit = instrument?.hitTypes.find(({ id }) => id === hitId);
		return `${instrument?.name ?? 'Instrument'}: ${hit?.description || hit?.key || 'Sample'}`;
	}

	function handleFile(event: Event, instrumentId: InstrumentId, hitId: HitId) {
		const fileInput = event.target as HTMLInputElement;
		if (fileInput.files && fileInput.files[0]) {
			let file = fileInput.files[0];
			onEvent({ event: InstrumentEvent.ChangeSample, instrumentId, file, hitId });
		}
	}

	function isRecordingHit(instrumentId: InstrumentId, hitId: HitId) {
		return recording?.instrumentId === instrumentId && recording.hitId === hitId;
	}

	function recordingTime(seconds: number) {
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
	}

	function stopMicrophone() {
		mediaStream?.getTracks().forEach((track) => track.stop());
		mediaStream = null;
		if (elapsedTimer) clearInterval(elapsedTimer);
		elapsedTimer = null;
	}

	function resetRecorder() {
		stopMicrophone();
		wavRecorder = null;
		if (!isDestroyed) recording = null;
	}

	async function startRecording(instrumentId: InstrumentId, hitId: HitId) {
		recordingError = null;

		if (!navigator.mediaDevices?.getUserMedia || !WavRecorder.isSupported()) {
			recordingError = {
				hitId,
				message: 'Audio recording is not supported by this browser.'
			};
			return;
		}

		recording = { instrumentId, hitId, phase: 'requesting' };
		try {
			wavRecorder = new WavRecorder();
			await wavRecorder.prepare();
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			if (isDestroyed || !isRecordingHit(instrumentId, hitId)) {
				stream.getTracks().forEach((track) => track.stop());
				return;
			}

			mediaStream = stream;
			await wavRecorder.start(stream);
			recording = { instrumentId, hitId, phase: 'recording' };
			elapsedSeconds = 0;
			elapsedTimer = setInterval(() => {
				elapsedSeconds++;
				if (elapsedSeconds >= 60) void stopRecording();
			}, 1000);
		} catch (error) {
			await wavRecorder?.cancel().catch(() => undefined);
			resetRecorder();
			const permissionDenied =
				error instanceof DOMException &&
				(error.name === 'NotAllowedError' || error.name === 'SecurityError');
			recordingError = {
				hitId,
				message: permissionDenied
					? 'Microphone access was denied. Allow access in your browser settings and try again.'
					: 'Could not start audio recording. Check your microphone and try again.'
			};
		}
	}

	async function stopRecording() {
		if (!wavRecorder || recording?.phase !== 'recording') return;
		const target = recording;
		recording.phase = 'stopping';
		const recorder = wavRecorder;
		try {
			const blob = await recorder.stop();
			resetRecorder();
			if (isDestroyed) return;
			if (blob.size <= 44) {
				recordingError = {
					hitId: target.hitId,
					message: 'No audio was captured. Please try again.'
				};
				return;
			}
			const file = new File([blob], `recording-${Date.now()}.wav`, { type: blob.type });
			await onEvent({
				event: InstrumentEvent.ChangeSample,
				instrumentId: target.instrumentId,
				hitId: target.hitId,
				file
			});
			if (isDestroyed) return;
			trimming = {
				instrumentId: target.instrumentId,
				hitId: target.hitId,
				fileName: file.name,
				label: sampleLabel(target.instrumentId, target.hitId),
				sourceBlob: file,
				autoSelectFirstTransient: true
			};
		} catch (error) {
			console.error('Could not finish audio recording', error);
			const hitId = target.hitId;
			resetRecorder();
			recordingError = { hitId, message: 'The recording failed. Please try again.' };
		}
	}

	function saveSampleTrim(startSeconds: number, endSeconds: number) {
		if (!trimming) return;
		onEvent({
			event: InstrumentEvent.ChangeSampleTrim,
			instrumentId: trimming.instrumentId,
			hitId: trimming.hitId,
			startSeconds,
			endSeconds
		});
		trimming = null;
	}

	onDestroy(() => {
		isDestroyed = true;
		void wavRecorder?.cancel();
		stopMicrophone();
	});
</script>

<div class="w-full overflow-x-auto">
	<h1 class="text-xl">Instruments</h1>
	<p class="mb-2 text-sm text-gray-600">
		Upload a sample or record one with your microphone. Recordings are stored in this browser and
		included when you save your groove.
	</p>
	{#each ui.instruments as instrumentUi}
		<div
			id="instrument-config-container"
			class="mb-2"
			data-testid={`instrument-container-${instrumentUi.id}`}
		>
			<div class="flex w-full gap-2 p-1">
				<div class="">{instrumentUi.gridIndex}</div>
				<input
					aria-label={`Instrument ${instrumentUi.gridIndex} name`}
					value={instrumentUi.name}
					oninput={(e: Event) => {
						const target = e.target as HTMLInputElement | null;
						if (target) {
							onEvent({
								event: InstrumentEvent.RenameInstrument,
								instrumentId: instrumentUi.id,
								newName: target.value
							});
						}
					}}
					type="text"
					class="input input-xs input-bordered w-24"
				/>
				<button
					class="btn btn-outline btn-xs"
					disabled={recording?.instrumentId === instrumentUi.id}
					onclick={() =>
						onEvent({ event: InstrumentEvent.RemoveInstrument, instrumentId: instrumentUi.id })}
				>
					🗑️ Delete
				</button>
				<button
					class="btn btn-outline btn-xs"
					onclick={() => onEvent({ event: InstrumentEvent.MoveUp, instrumentId: instrumentUi.id })}
				>
					⬆️ Move Up
				</button>
				<button
					class="btn btn-outline btn-xs"
					onclick={() =>
						onEvent({ event: InstrumentEvent.MoveDown, instrumentId: instrumentUi.id })}
				>
					⬇️ Move Down
				</button>
				<button
					class="btn btn-outline btn-xs"
					onclick={() => onEvent({ event: InstrumentEvent.AddHit, instrumentId: instrumentUi.id })}
				>
					＋ Add Hit
				</button>
			</div>

			{#each [...instrumentUi.hitTypes] as hitUi}
				<ul class="ml-8 text-sm text-gray-600" data-testid={`instrument-hit-${hitUi.id}`}>
					<li class="flex-right flex gap-2 p-1">
						<input
							aria-label={`Hit key for ${instrumentUi.name}`}
							value={hitUi.key}
							oninput={(e: Event) => {
								const target = e.target as HTMLInputElement | null;
								if (target) {
									const duplicate = instrumentUi.hitTypes.some(
										(hit) => hit.id !== hitUi.id && hit.key === target.value
									);
									if (duplicate) {
										target.value = hitUi.key;
										return;
									}
									onEvent({
										event: InstrumentEvent.ChangeHitKey,
										instrumentId: instrumentUi.id,
										hitId: hitUi.id,
										newKey: target.value
									});
								}
							}}
							type="text"
							class="input input-xs input-bordered w-8"
						/>
						➜
						<input
							aria-label={`Hit description for ${instrumentUi.name}`}
							value={hitUi.description}
							oninput={(e: Event) => {
								const target = e.target as HTMLInputElement | null;
								if (target) {
									onEvent({
										event: InstrumentEvent.ChangeHitDescription,
										instrumentId: instrumentUi.id,
										hitId: hitUi.id,
										description: target.value
									});
								}
							}}
							type="text"
							class="input input-xs input-bordered w-24"
						/>
						<label class="flex items-center gap-1 whitespace-nowrap">
							Volume
							<input
								aria-label={`Sample volume for ${hitUi.description || instrumentUi.name}`}
								type="range"
								min="0"
								max="100"
								step="1"
								value={Math.round(hitUi.volumeMultiplier * 100)}
								oninput={(e: Event) => {
									const target = e.target as HTMLInputElement | null;
									if (target) {
										onEvent({
											event: InstrumentEvent.ChangeHitVolume,
											instrumentId: instrumentUi.id,
											hitId: hitUi.id,
											volumeMultiplier: Number(target.value) / 100
										});
									}
								}}
								class="range range-xs w-20"
							/>
							<span class="w-9 text-right">{Math.round(hitUi.volumeMultiplier * 100)}%</span>
						</label>

						<!-- Delete Button -->
						<button
							class="btn btn-outline btn-xs"
							disabled={isRecordingHit(instrumentUi.id, hitUi.id)}
							onclick={() =>
								onEvent({
									event: InstrumentEvent.RemoveHit,
									instrumentId: instrumentUi.id,
									hitId: hitUi.id
								})}
						>
							🗑️ Delete
						</button>
						<!-- Play button -->
						{#if hitUi.audioFileName != ''}
							<button
								class="btn btn-outline btn-xs"
								onclick={() =>
									onEvent({
										event: InstrumentEvent.PlayHit,
										instrumentHit: {
											instrumentId: instrumentUi.id,
											hitId: hitUi.id
										}
									})}
							>
								▶︎ Play
							</button>
							<button
								class="btn btn-outline btn-xs"
								disabled={recording !== null}
								onclick={() =>
									(trimming = {
										instrumentId: instrumentUi.id,
										hitId: hitUi.id,
										fileName: hitUi.audioFileKey,
										label: `${instrumentUi.name}: ${hitUi.description || hitUi.key}`,
										initialStartSeconds: hitUi.trimStartSeconds,
										initialEndSeconds: hitUi.trimEndSeconds
									})}
								aria-label={`Trim sample for ${hitUi.description || instrumentUi.name}`}
							>
								✂ Trim
							</button>
						{/if}

						<!-- This button is a proxy for the input below it to hide the un-needed file input UI -->
						<button
							class="btn btn-outline btn-xs text-center text-sm font-semibold"
							class:btn-warning={!hitUi.audioFileName}
							disabled={recording !== null}
							onclick={() => document.getElementById(`hidden-file-input-${hitUi.id}`)?.click()}
						>
							{#if hitUi.audioFileName != ''}
								{hitUi.audioFileName}
							{:else}
								Upload sample
							{/if}
						</button>
						<input
							id="hidden-file-input-{hitUi.id}"
							type="file"
							onchange={(e) => handleFile(e, instrumentUi.id, hitUi.id)}
							accept="audio/*"
							hidden
						/>

						{#if isRecordingHit(instrumentUi.id, hitUi.id)}
							<button
								class="btn btn-error btn-xs"
								disabled={recording?.phase !== 'recording'}
								onclick={stopRecording}
								aria-label={`Stop recording sample for ${hitUi.description || instrumentUi.name}`}
							>
								{recording?.phase === 'requesting'
									? 'Requesting microphone…'
									: recording?.phase === 'stopping'
										? 'Saving…'
										: `■ Stop ${recordingTime(elapsedSeconds)}`}
							</button>
						{:else}
							<button
								class="btn btn-outline btn-xs"
								disabled={recording !== null}
								onclick={() => startRecording(instrumentUi.id, hitUi.id)}
								aria-label={`Record sample for ${hitUi.description || instrumentUi.name}`}
							>
								⏺ Record
							</button>
						{/if}

						{#if recordingError?.hitId === hitUi.id}
							<span class="max-w-72 text-error" role="alert">{recordingError.message}</span>
						{/if}
					</li>
				</ul>
			{/each}
		</div>
	{/each}

	<button
		class="btn btn-outline btn-xs"
		onclick={() => onEvent({ event: InstrumentEvent.AddInstrument })}
	>
		Add Instrument
	</button>
</div>

{#if trimming}
	<SampleTrimmer
		fileName={trimming.fileName}
		sampleLabel={trimming.label}
		sourceBlob={trimming.sourceBlob}
		autoSelectFirstTransient={trimming.autoSelectFirstTransient}
		initialStartSeconds={trimming.initialStartSeconds}
		initialEndSeconds={trimming.initialEndSeconds}
		onSave={saveSampleTrim}
		onClose={() => (trimming = null)}
	/>
{/if}
