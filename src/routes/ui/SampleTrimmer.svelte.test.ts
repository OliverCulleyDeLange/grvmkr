// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { AudioDb } from '$lib';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SampleTrimmer from './SampleTrimmer.svelte';

const samples = Float32Array.from([0, 0.25, -0.5, 1, -1, 0.5, 0.1, 0]);
const decodedAudio = {
	length: samples.length,
	duration: 2,
	numberOfChannels: 1,
	sampleRate: 4,
	getChannelData: () => samples
} as unknown as AudioBuffer;

describe('SampleTrimmer', () => {
	beforeEach(() => {
		vi.spyOn(AudioDb.prototype, 'loadAudioBlob').mockResolvedValue({
			arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8))
		} as unknown as Blob);
		globalThis.AudioContext = vi.fn().mockImplementation(() => ({
			decodeAudioData: vi.fn().mockResolvedValue(decodedAudio),
			resume: vi.fn().mockResolvedValue(undefined),
			close: vi.fn().mockResolvedValue(undefined),
			createBufferSource: vi.fn(),
			destination: {}
		}));
	});

	afterEach(() => vi.restoreAllMocks());

	it('renders a waveform and saves the selected range as a WAV file', async () => {
		const onSave = vi.fn();
		render(SampleTrimmer, {
			fileName: 'sample.webm',
			sampleLabel: 'Drum: Main hit',
			onSave,
			onClose: vi.fn()
		});

		expect(await screen.findByTestId('waveform')).toBeInTheDocument();
		expect(screen.getByText('Selected 0:02.000 of 0:02.000')).toBeInTheDocument();

		await fireEvent.keyDown(screen.getByRole('slider', { name: 'Trim start' }), {
			key: 'ArrowRight'
		});
		await fireEvent.keyDown(screen.getByRole('slider', { name: 'Trim end' }), {
			key: 'ArrowLeft'
		});
		expect(screen.getByText('Start: 0:00.020')).toBeInTheDocument();
		expect(screen.getByText('End: 0:01.980')).toBeInTheDocument();

		for (let index = 0; index < 24; index++) {
			await fireEvent.keyDown(screen.getByRole('slider', { name: 'Trim start' }), {
				key: 'ArrowRight'
			});
			await fireEvent.keyDown(screen.getByRole('slider', { name: 'Trim end' }), {
				key: 'ArrowLeft'
			});
		}
		expect(screen.getByText('Selected 0:01.000 of 0:02.000')).toBeInTheDocument();

		await fireEvent.click(screen.getByRole('button', { name: 'Apply trim' }));

		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(onSave.mock.calls[0][0]).toBeCloseTo(0.5);
		expect(onSave.mock.calls[0][1]).toBeCloseTo(1.5);
	});

	it('distinguishes a missing stored sample from a decoding error', async () => {
		vi.mocked(AudioDb.prototype.loadAudioBlob).mockRejectedValueOnce(
			'loadAudio: onsuccess but no result'
		);
		render(SampleTrimmer, {
			fileName: 'missing.webm',
			sampleLabel: 'Drum: Main hit',
			onSave: vi.fn(),
			onClose: vi.fn()
		});

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'The audio for this sample is missing. Record or upload it again.'
		);
	});

	it('sets the trim range by dragging anywhere across the waveform', async () => {
		render(SampleTrimmer, {
			fileName: 'sample.wav',
			sampleLabel: 'Drum: Main hit',
			onSave: vi.fn(),
			onClose: vi.fn()
		});

		const waveform = await screen.findByTestId('waveform');
		vi.spyOn(waveform, 'getBoundingClientRect').mockReturnValue({
			left: 0,
			width: 200,
			right: 200,
			top: 0,
			bottom: 160,
			height: 160,
			x: 0,
			y: 0,
			toJSON: () => ({})
		});

		const pointerEvent = (type: string, clientX: number) => {
			const event = new Event(type, { bubbles: true });
			Object.defineProperties(event, {
				clientX: { value: clientX },
				pointerId: { value: 1 }
			});
			return event;
		};
		await fireEvent(waveform, pointerEvent('pointerdown', 25));
		await fireEvent(waveform, pointerEvent('pointermove', 175));
		await fireEvent(waveform, pointerEvent('pointerup', 175));

		expect(screen.getByText('Start: 0:00.250')).toBeInTheDocument();
		expect(screen.getByText('End: 0:01.750')).toBeInTheDocument();
		expect(screen.getByText('Selected 0:01.500 of 0:02.000')).toBeInTheDocument();
	});

	it('reopens with previously saved non-destructive trim points', async () => {
		render(SampleTrimmer, {
			fileName: 'sample.wav',
			sampleLabel: 'Drum: Main hit',
			initialStartSeconds: 0.25,
			initialEndSeconds: 1.25,
			onSave: vi.fn(),
			onClose: vi.fn()
		});

		expect(await screen.findByText('Start: 0:00.250')).toBeInTheDocument();
		expect(screen.getByText('End: 0:01.250')).toBeInTheDocument();
		expect(screen.getByText('Selected 0:01.000 of 0:02.000')).toBeInTheDocument();
	});
});
