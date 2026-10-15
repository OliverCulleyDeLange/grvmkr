// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InstrumentEvent, type InstrumentsUi, type UiEvents } from '$lib';
import Instruments from './Instruments.svelte';

const ui: InstrumentsUi = {
	instruments: [
		{
			id: 'instrument-1',
			name: 'My instrument',
			gridIndex: 0,
			hitTypes: [
				{
					id: 'hit-1',
					key: 'X',
					description: 'Main hit',
					audioFileKey: '',
					audioFileName: ''
				}
			]
		}
	]
};

let processor: { onaudioprocess: ((event: AudioProcessingEvent) => void) | null };

class MockRecordingAudioContext {
	sampleRate = 48000;
	state: AudioContextState = 'running';
	destination = {} as AudioDestinationNode;

	createMediaStreamSource() {
		return { connect: vi.fn(), disconnect: vi.fn() };
	}

	createScriptProcessor() {
		processor = { onaudioprocess: null };
		return Object.assign(processor, { connect: vi.fn(), disconnect: vi.fn() });
	}

	createGain() {
		return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
	}

	decodeAudioData() {
		const samples = new Float32Array(100);
		samples[40] = 0.1;
		samples[41] = 0.6;
		samples[42] = -0.8;
		return Promise.resolve({
			length: samples.length,
			duration: 0.1,
			numberOfChannels: 1,
			sampleRate: 1000,
			getChannelData: () => samples
		} as unknown as AudioBuffer);
	}

	resume = vi.fn().mockResolvedValue(undefined);
	close = vi.fn().mockResolvedValue(undefined);
}

describe('recording instrument samples', () => {
	const stopTrack = vi.fn();
	const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;

	beforeEach(() => {
		stopTrack.mockClear();
		Object.defineProperty(navigator, 'mediaDevices', {
			configurable: true,
			value: { getUserMedia: vi.fn().mockResolvedValue(stream) }
		});
		globalThis.AudioContext = MockRecordingAudioContext as unknown as typeof AudioContext;
	});

	it('captures microphone audio and sends it through the existing sample-change flow', async () => {
		const events: UiEvents[] = [];
		render(Instruments, { ui, onEvent: (event) => events.push(event) });

		await fireEvent.click(screen.getByRole('button', { name: 'Record sample for Main hit' }));

		expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true });
		const stopButton = await screen.findByRole('button', {
			name: 'Stop recording sample for Main hit'
		});
		expect(stopButton).toHaveTextContent('Stop 0:00');
		processor.onaudioprocess?.({
			inputBuffer: { getChannelData: () => Float32Array.from([0.1, -0.2, 0.3]) }
		} as unknown as AudioProcessingEvent);

		await fireEvent.click(stopButton);

		await waitFor(() => {
			expect(events).toHaveLength(1);
		});
		expect(stopTrack).toHaveBeenCalledOnce();
		expect(events[0]).toMatchObject({
			event: InstrumentEvent.ChangeSample,
			instrumentId: 'instrument-1',
			hitId: 'hit-1'
		});
		if (events[0].event !== InstrumentEvent.ChangeSample) throw new Error('Unexpected event');
		expect(events[0].file).toBeInstanceOf(File);
		expect(events[0].file.name).toMatch(/^recording-\d+\.wav$/);
		expect(events[0].file.type).toBe('audio/wav');
		expect(events[0].file.size).toBeGreaterThan(44);
		expect(
			await screen.findByRole('dialog', { name: 'Trim sample for My instrument: Main hit' })
		).toBeInTheDocument();
		expect(await screen.findByRole('slider', { name: 'Trim start' })).toHaveAttribute(
			'aria-valuetext',
			'0:00.040'
		);
		expect(screen.getByRole('button', { name: 'Record sample for Main hit' })).toBeEnabled();
	});

	it('explains how to recover when microphone permission is denied', async () => {
		vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
			new DOMException('Permission denied', 'NotAllowedError')
		);
		render(Instruments, { ui, onEvent: vi.fn() });

		await fireEvent.click(screen.getByRole('button', { name: 'Record sample for Main hit' }));

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Microphone access was denied. Allow access in your browser settings and try again.'
		);
		expect(screen.getByRole('button', { name: 'Record sample for Main hit' })).toBeEnabled();
	});
});
