import type { InstrumentHit } from '../types/grid_domain';
import type { HitId, HitType } from '../types/instrument_domain';
import type { SongSchedule } from './song_schedule';

// One Float32Array per channel. Mono samples have a single channel.
export type Pcm = Float32Array[];

// Keeps only the part of the sample the hit has been trimmed to
export function trimSample(
	sample: Pcm,
	{ trimStartSeconds, trimEndSeconds }: Pick<HitType, 'trimStartSeconds' | 'trimEndSeconds'>,
	sampleRate: number
): Pcm {
	const start = Math.round(Math.max(0, trimStartSeconds ?? 0) * sampleRate);
	const end =
		trimEndSeconds === undefined
			? undefined
			: Math.max(start, Math.round(trimEndSeconds * sampleRate));
	return sample.map((channel) => channel.subarray(start, end));
}

// Mixes the scheduled hits into mono or stereo PCM. All samples must already be at `sampleRate`.
// The result runs past the end of the last grid if needed, so the final hits can ring out.
export function mixSong(
	schedule: SongSchedule,
	samples: Map<HitId, Pcm>,
	getVolume: (hit: InstrumentHit) => number,
	sampleRate: number
): Pcm {
	const toFrame = (ms: number) => Math.round((ms / 1000) * sampleRate);

	const placedHits = schedule.hits.flatMap(({ hit, timeMs }) => {
		const sample = samples.get(hit.hitId);
		return sample ? [{ sample, start: toFrame(timeMs), volume: getVolume(hit) }] : [];
	});

	let length = toFrame(schedule.durationMs);
	let channelCount = 1;
	for (const { sample, start } of placedHits) {
		length = Math.max(length, start + sample[0].length);
		if (sample.length > 1) channelCount = 2;
	}

	const mix = Array.from({ length: channelCount }, () => new Float32Array(length));
	for (const { sample, start, volume } of placedHits) {
		mix.forEach((output, channel) => {
			const input = sample[channel] ?? sample[0];
			for (let i = 0; i < input.length; i++) output[start + i] += input[i] * volume;
		});
	}

	preventClipping(mix);
	return mix;
}

// Many instruments hitting at once can exceed full scale. Turn the whole song down to fit,
// rather than letting the encoder distort the loud parts.
function preventClipping(mix: Pcm) {
	let peak = 0;
	for (const channel of mix) {
		for (const value of channel) peak = Math.max(peak, Math.abs(value));
	}
	if (peak <= 1) return;
	for (const channel of mix) {
		for (let i = 0; i < channel.length; i++) channel[i] /= peak;
	}
}
