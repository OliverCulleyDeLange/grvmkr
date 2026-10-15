import { describe, expect, it } from 'vitest';
import {
	encodeAudioBufferRangeAsWav,
	findFirstTransientSeconds,
	formatSampleTime,
	getWaveformPeaks
} from './sample_trimmer';

function fakeAudioBuffer(samples: number[], sampleRate = 4): AudioBuffer {
	const channel = Float32Array.from(samples);
	return {
		length: channel.length,
		duration: channel.length / sampleRate,
		numberOfChannels: 1,
		sampleRate,
		getChannelData: () => channel
	} as unknown as AudioBuffer;
}

describe('sample trimming', () => {
	it('summarises the waveform into peak buckets', () => {
		const buffer = fakeAudioBuffer([0.1, -0.7, 0.2, 0.9, -0.4, 0.3, -1, 0.2]);

		expect(getWaveformPeaks(buffer, 4)).toEqual([
			expect.closeTo(0.7),
			expect.closeTo(0.9),
			expect.closeTo(0.4),
			expect.closeTo(1)
		]);
	});

	it('encodes only the selected frames as 16-bit PCM WAV', async () => {
		const buffer = fakeAudioBuffer([0, 0.25, -0.5, 1, -1, 0.5, 0.1, 0]);

		const wav = encodeAudioBufferRangeAsWav(buffer, 0.25, 1.25);
		const view = new DataView(await wav.arrayBuffer());

		expect(wav.type).toBe('audio/wav');
		expect(wav.size).toBe(52); // 44-byte header + four mono 16-bit frames
		expect(String.fromCharCode(...new Uint8Array(view.buffer, 0, 4))).toBe('RIFF');
		expect(String.fromCharCode(...new Uint8Array(view.buffer, 8, 4))).toBe('WAVE');
		expect(view.getUint32(40, true)).toBe(8);
		expect(view.getInt16(44, true)).toBe(Math.trunc(0.25 * 0x7fff));
		expect(view.getInt16(46, true)).toBe(-0.5 * 0x8000);
		expect(view.getInt16(48, true)).toBe(0x7fff);
		expect(view.getInt16(50, true)).toBe(-0x8000);
	});

	it('formats sample positions to millisecond precision', () => {
		expect(formatSampleTime(62.3456)).toBe('1:02.346');
	});

	it('finds the quiet leading edge of the first transient after silence', () => {
		const samples = Array(100).fill(0);
		samples.push(0.02, 0.05, 0.4, -0.8, 0.3);

		expect(findFirstTransientSeconds(fakeAudioBuffer(samples, 1000))).toBeCloseTo(0.1);
	});

	it('keeps the start at zero when no meaningful transient is present', () => {
		expect(findFirstTransientSeconds(fakeAudioBuffer(Array(100).fill(0.0001), 1000))).toBe(0);
	});
});
