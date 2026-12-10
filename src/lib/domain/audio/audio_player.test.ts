import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioPlayer } from './audio_player';

describe('AudioPlayer trim playback', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('plays only the selected range without changing the decoded audio', async () => {
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })
		);
		const start = vi.fn();
		const source = {
			buffer: null,
			connect: vi.fn(),
			disconnect: vi.fn(),
			start,
			onended: null
		};
		const context = {
			currentTime: 10,
			destination: {},
			decodeAudioData: vi.fn().mockResolvedValue({ duration: 2 }),
			createGain: () => ({
				gain: { value: 0, setValueAtTime: vi.fn() },
				connect: vi.fn(),
				disconnect: vi.fn()
			}),
			createBufferSource: () => source
		} as unknown as AudioContext;
		const player = new AudioPlayer('sample.wav', 0.25, 1.25);

		await player.loadAudio(context);
		player.play(50);

		expect(start).toHaveBeenCalledWith(10.05, 0.25, 1);
		expect(context.decodeAudioData).toHaveBeenCalledOnce();
	});
});
