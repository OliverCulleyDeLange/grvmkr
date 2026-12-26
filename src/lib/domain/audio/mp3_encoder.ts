import type { Pcm } from './song_mixer';

const BITRATE_KBPS = 192;
const MAX_BLOCKING_MS = 50;

export async function encodeMp3(pcm: Pcm, sampleRate: number): Promise<Blob> {
	// Loaded on demand, as most visits never export
	const { createMp3Encoder } = await import('wasm-media-encoders');
	const encoder = await createMp3Encoder();
	encoder.configure({
		sampleRate,
		channels: pcm.length === 1 ? 1 : 2,
		bitrate: BITRATE_KBPS
	});

	const parts: Uint8Array<ArrayBuffer>[] = [];
	let lastYield = performance.now();
	for (let start = 0; start < pcm[0].length; start += sampleRate) {
		const chunk = pcm.map((channel) => channel.subarray(start, start + sampleRate));
		// The encoder reuses its output buffer, so each part must be copied
		parts.push(new Uint8Array(encoder.encode(chunk as [Float32Array, Float32Array])));

		// Let the UI and any playback breathe
		if (performance.now() - lastYield > MAX_BLOCKING_MS) {
			await new Promise((resolve) => setTimeout(resolve));
			lastYield = performance.now();
		}
	}
	parts.push(new Uint8Array(encoder.finalize()));

	return new Blob(parts, { type: 'audio/mpeg' });
}
