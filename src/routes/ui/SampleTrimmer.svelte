<script lang="ts">
	import { AudioDb, findFirstTransientSeconds, formatSampleTime, getWaveformPeaks } from '$lib';
	import { onDestroy, onMount } from 'svelte';

	let {
		fileName,
		sampleLabel,
		sourceBlob,
		autoSelectFirstTransient = false,
		initialStartSeconds,
		initialEndSeconds,
		onSave,
		onClose
	}: {
		fileName: string;
		sampleLabel: string;
		sourceBlob?: Blob;
		autoSelectFirstTransient?: boolean;
		initialStartSeconds?: number;
		initialEndSeconds?: number;
		onSave: (startSeconds: number, endSeconds: number) => void;
		onClose: () => void;
	} = $props();

	let audioContext: AudioContext | null = null;
	let audioBuffer = $state<AudioBuffer | null>(null);
	let peaks = $state<number[]>([]);
	let startSeconds = $state(0);
	let endSeconds = $state(0);
	let loading = $state(true);
	let error = $state('');
	let previewing = $state(false);
	let previewSource: AudioBufferSourceNode | null = null;
	let waveformElement = $state<HTMLDivElement | null>(null);
	let draggingHandle: 'start' | 'end' | null = null;
	let selectionAnchor: number | null = null;

	const duration = $derived(audioBuffer?.duration ?? 0);
	const minimumSelection = $derived(Math.min(0.01, duration));
	const startPercent = $derived(duration ? (startSeconds / duration) * 100 : 0);
	const endPercent = $derived(duration ? (endSeconds / duration) * 100 : 100);

	function readBlob(blob: Blob): Promise<ArrayBuffer> {
		if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result as ArrayBuffer);
			reader.onerror = () => reject(reader.error);
			reader.readAsArrayBuffer(blob);
		});
	}

	onMount(async () => {
		try {
			const AudioCtx =
				window.AudioContext ||
				(window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!AudioCtx) throw new Error('Web Audio is not supported by this browser.');
			audioContext = new AudioCtx();
			const blob = sourceBlob ?? (await new AudioDb().loadAudioBlob(fileName));
			audioBuffer = await audioContext.decodeAudioData(await readBlob(blob));
			endSeconds = Math.min(initialEndSeconds ?? audioBuffer.duration, audioBuffer.duration);
			if (initialStartSeconds !== undefined) {
				startSeconds = Math.min(initialStartSeconds, Math.max(0, endSeconds - 0.01));
			} else if (autoSelectFirstTransient) {
				startSeconds = Math.min(
					findFirstTransientSeconds(audioBuffer),
					Math.max(0, endSeconds - 0.01)
				);
			}
			peaks = getWaveformPeaks(audioBuffer);
		} catch (loadError) {
			console.error('Could not load sample for trimming', loadError);
			error =
				loadError === 'loadAudio: onsuccess but no result'
					? 'The audio for this sample is missing. Record or upload it again.'
					: 'This sample could not be decoded for trimming.';
		} finally {
			loading = false;
		}
	});

	function setStart(value: number) {
		startSeconds = Math.min(value, endSeconds - minimumSelection);
		stopPreview();
	}

	function setEnd(value: number) {
		endSeconds = Math.max(value, startSeconds + minimumSelection);
		stopPreview();
	}

	function secondsAtPointer(event: PointerEvent) {
		if (!waveformElement || !duration) return 0;
		const bounds = waveformElement.getBoundingClientRect();
		const position = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left));
		return (position / bounds.width) * duration;
	}

	function moveHandle(handle: 'start' | 'end', value: number) {
		if (handle === 'start') setStart(Math.max(0, value));
		else setEnd(Math.min(duration, value));
	}

	function startHandleDrag(handle: 'start' | 'end', event: PointerEvent) {
		event.stopPropagation();
		draggingHandle = handle;
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		moveHandle(handle, secondsAtPointer(event));
	}

	function dragHandle(event: PointerEvent) {
		if (draggingHandle) moveHandle(draggingHandle, secondsAtPointer(event));
	}

	function stopHandleDrag() {
		draggingHandle = null;
	}

	function setSelectionFromPointer(value: number) {
		if (selectionAnchor === null) return;
		let start = Math.min(selectionAnchor, value);
		let end = Math.max(selectionAnchor, value);

		if (end - start < minimumSelection) {
			if (value < selectionAnchor) start = Math.max(0, end - minimumSelection);
			else end = Math.min(duration, start + minimumSelection);
		}

		startSeconds = start;
		endSeconds = end;
		stopPreview();
	}

	function startSelectionDrag(event: PointerEvent) {
		if ((event.target as Element).closest('.trim-handle')) return;
		selectionAnchor = secondsAtPointer(event);
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		setSelectionFromPointer(selectionAnchor);
	}

	function dragSelection(event: PointerEvent) {
		if (selectionAnchor !== null) setSelectionFromPointer(secondsAtPointer(event));
	}

	function stopSelectionDrag() {
		selectionAnchor = null;
	}

	function moveHandleWithKeyboard(handle: 'start' | 'end', event: KeyboardEvent) {
		const current = handle === 'start' ? startSeconds : endSeconds;
		const step = Math.max(0.01, duration / 100);
		let next = current;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= step;
		else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += step;
		else if (event.key === 'Home') next = handle === 'start' ? 0 : startSeconds + minimumSelection;
		else if (event.key === 'End')
			next = handle === 'start' ? endSeconds - minimumSelection : duration;
		else return;

		event.preventDefault();
		moveHandle(handle, next);
	}

	async function previewSelection() {
		if (!audioContext || !audioBuffer) return;
		stopPreview();
		await audioContext.resume();
		const source = audioContext.createBufferSource();
		source.buffer = audioBuffer;
		source.connect(audioContext.destination);
		source.onended = () => {
			source.disconnect();
			if (previewSource === source) previewSource = null;
			previewing = false;
		};
		previewSource = source;
		previewing = true;
		source.start(0, startSeconds, endSeconds - startSeconds);
	}

	function stopPreview() {
		if (!previewSource) return;
		previewSource.onended = null;
		try {
			previewSource.stop();
		} catch {
			// The preview may already have ended.
		}
		previewSource.disconnect();
		previewSource = null;
		previewing = false;
	}

	function applyTrim() {
		if (!audioBuffer) return;
		stopPreview();
		onSave(startSeconds, endSeconds);
	}

	onDestroy(() => {
		stopPreview();
		void audioContext?.close();
	});
</script>

<dialog open class="modal" aria-label={`Trim sample for ${sampleLabel}`}>
	<div class="modal-box max-w-3xl border-2 border-gray-400">
		<h2 class="text-lg font-bold">Trim sample</h2>
		<p class="mb-4 text-sm text-gray-600">{sampleLabel}</p>

		{#if loading}
			<p aria-live="polite">Loading waveform…</p>
		{:else if error}
			<p class="text-error" role="alert">{error}</p>
		{:else if audioBuffer}
			<div
				bind:this={waveformElement}
				class="relative h-40 cursor-crosshair select-none overflow-hidden rounded bg-base-200"
				data-testid="waveform"
				onpointerdown={startSelectionDrag}
				onpointermove={dragSelection}
				onpointerup={stopSelectionDrag}
				onpointercancel={stopSelectionDrag}
			>
				<svg
					viewBox={`0 0 ${peaks.length} 100`}
					preserveAspectRatio="none"
					class="h-full w-full"
					aria-label="Audio waveform with selected trim range"
					role="img"
				>
					{#each peaks as peak, index}
						{@const height = Math.max(1, peak * 94)}
						{@const position = ((index + 0.5) / peaks.length) * 100}
						<rect
							x={index}
							y={(100 - height) / 2}
							width="0.72"
							{height}
							class={position >= startPercent && position <= endPercent
								? 'fill-primary'
								: 'fill-base-content/25'}
						/>
					{/each}
				</svg>
				<div
					class="pointer-events-none absolute inset-y-0 left-0 bg-base-content/20"
					style={`width: ${startPercent}%`}
				></div>
				<div
					class="pointer-events-none absolute inset-y-0 right-0 bg-base-content/20"
					style={`width: ${100 - endPercent}%`}
				></div>
				<div
					class="pointer-events-none absolute inset-y-0 border-y-2 border-primary/60"
					style={`left: ${startPercent}%; width: ${endPercent - startPercent}%`}
				></div>

				<button
					type="button"
					class="trim-handle absolute inset-y-0 z-10 w-5 -translate-x-1/2 cursor-ew-resize touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
					style={`left: ${startPercent}%`}
					role="slider"
					aria-label="Trim start"
					aria-valuemin="0"
					aria-valuemax={endSeconds - minimumSelection}
					aria-valuenow={startSeconds}
					aria-valuetext={formatSampleTime(startSeconds)}
					onpointerdown={(event) => startHandleDrag('start', event)}
					onpointermove={dragHandle}
					onpointerup={stopHandleDrag}
					onpointercancel={stopHandleDrag}
					onkeydown={(event) => moveHandleWithKeyboard('start', event)}
				>
					<span class="mx-auto block h-full w-1 bg-primary"></span>
					<span
						class="absolute left-1/2 top-1/2 h-9 w-4 -translate-x-1/2 -translate-y-1/2 rounded bg-primary shadow"
					></span>
				</button>
				<button
					type="button"
					class="trim-handle absolute inset-y-0 z-10 w-5 -translate-x-1/2 cursor-ew-resize touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
					style={`left: ${endPercent}%`}
					role="slider"
					aria-label="Trim end"
					aria-valuemin={startSeconds + minimumSelection}
					aria-valuemax={duration}
					aria-valuenow={endSeconds}
					aria-valuetext={formatSampleTime(endSeconds)}
					onpointerdown={(event) => startHandleDrag('end', event)}
					onpointermove={dragHandle}
					onpointerup={stopHandleDrag}
					onpointercancel={stopHandleDrag}
					onkeydown={(event) => moveHandleWithKeyboard('end', event)}
				>
					<span class="mx-auto block h-full w-1 bg-primary"></span>
					<span
						class="absolute left-1/2 top-1/2 h-9 w-4 -translate-x-1/2 -translate-y-1/2 rounded bg-primary shadow"
					></span>
				</button>
			</div>

			<div class="mt-3 flex justify-between text-sm font-medium">
				<span>Start: {formatSampleTime(startSeconds)}</span>
				<span>End: {formatSampleTime(endSeconds)}</span>
			</div>

			<p class="mt-3 text-sm">
				Selected {formatSampleTime(endSeconds - startSeconds)} of {formatSampleTime(duration)}
			</p>
		{/if}

		<div class="modal-action">
			<button class="btn btn-outline btn-sm" onclick={onClose}>Cancel</button>
			{#if audioBuffer}
				<button
					class="btn btn-outline btn-sm"
					onclick={previewing ? stopPreview : previewSelection}
				>
					{previewing ? '■ Stop preview' : '▶ Preview selection'}
				</button>
				<button class="btn btn-primary btn-sm" onclick={applyTrim}>Apply trim</button>
			{/if}
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button aria-label="Close sample trimmer" onclick={onClose}>close</button>
	</form>
</dialog>
