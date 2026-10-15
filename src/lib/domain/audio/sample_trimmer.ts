export function getWaveformPeaks(audioBuffer: AudioBuffer, bucketCount = 180): number[] {
	const count = Math.max(1, Math.min(bucketCount, audioBuffer.length));
	const bucketSize = audioBuffer.length / count;
	const peaks: number[] = [];

	for (let bucket = 0; bucket < count; bucket++) {
		const from = Math.floor(bucket * bucketSize);
		const to = Math.max(from + 1, Math.floor((bucket + 1) * bucketSize));
		let peak = 0;
		for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
			const samples = audioBuffer.getChannelData(channel);
			for (let index = from; index < to && index < samples.length; index++) {
				peak = Math.max(peak, Math.abs(samples[index]));
			}
		}
		peaks.push(peak);
	}

	return peaks;
}

// Finds the onset of the first clear transient while ignoring low-level room noise.
export function findFirstTransientSeconds(audioBuffer: AudioBuffer): number {
	if (audioBuffer.length === 0 || audioBuffer.numberOfChannels === 0) return 0;

	const amplitudes = new Float32Array(audioBuffer.length);
	let recordingPeak = 0;
	for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
		const samples = audioBuffer.getChannelData(channel);
		for (let frame = 0; frame < audioBuffer.length; frame++) {
			const amplitude = Math.abs(samples[frame] ?? 0);
			amplitudes[frame] = Math.max(amplitudes[frame], amplitude);
			recordingPeak = Math.max(recordingPeak, amplitude);
		}
	}
	if (recordingPeak < 0.001) return 0;

	const analysisFrames = Math.min(audioBuffer.length, Math.max(1, audioBuffer.sampleRate / 2));
	const noiseSamples = Array.from(amplitudes.slice(0, analysisFrames)).sort((a, b) => a - b);
	const noiseFloor = noiseSamples[Math.floor(noiseSamples.length * 0.2)] ?? 0;
	const threshold = Math.max(0.003, noiseFloor * 5, recordingPeak * 0.08);
	let firstLoudFrame = amplitudes.findIndex((amplitude) => amplitude >= threshold);
	if (firstLoudFrame < 0) return 0;

	// Walk back from the threshold crossing to include the transient's quieter leading edge.
	const leadingEdgeThreshold = Math.max(0.001, noiseFloor * 2, recordingPeak * 0.01);
	const maximumLookback = Math.round(audioBuffer.sampleRate * 0.01);
	const earliestFrame = Math.max(0, firstLoudFrame - maximumLookback);
	while (firstLoudFrame > earliestFrame && amplitudes[firstLoudFrame - 1] > leadingEdgeThreshold) {
		firstLoudFrame--;
	}

	return firstLoudFrame / audioBuffer.sampleRate;
}

export function encodeAudioBufferRangeAsWav(
	audioBuffer: AudioBuffer,
	startSeconds: number,
	endSeconds: number
): Blob {
	const startFrame = Math.max(
		0,
		Math.min(audioBuffer.length - 1, Math.floor(startSeconds * audioBuffer.sampleRate))
	);
	const endFrame = Math.max(
		startFrame + 1,
		Math.min(audioBuffer.length, Math.ceil(endSeconds * audioBuffer.sampleRate))
	);
	const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, channel) =>
		audioBuffer.getChannelData(channel).slice(startFrame, endFrame)
	);
	return encodePcmChannelsAsWav(channels, audioBuffer.sampleRate);
}

export function encodePcmChannelsAsWav(channels: Float32Array[], sampleRate: number): Blob {
	if (channels.length === 0) throw new Error('At least one audio channel is required');
	const frameCount = channels[0].length;
	const channelCount = channels.length;
	const bytesPerSample = 2;
	const dataLength = frameCount * channelCount * bytesPerSample;
	const wav = new ArrayBuffer(44 + dataLength);
	const view = new DataView(wav);

	writeAscii(view, 0, 'RIFF');
	view.setUint32(4, 36 + dataLength, true);
	writeAscii(view, 8, 'WAVE');
	writeAscii(view, 12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channelCount, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
	view.setUint16(32, channelCount * bytesPerSample, true);
	view.setUint16(34, 16, true);
	writeAscii(view, 36, 'data');
	view.setUint32(40, dataLength, true);

	let offset = 44;
	for (let frame = 0; frame < frameCount; frame++) {
		for (let channel = 0; channel < channelCount; channel++) {
			const sample = Math.max(-1, Math.min(1, channels[channel][frame] ?? 0));
			view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
			offset += bytesPerSample;
		}
	}

	return new Blob([wav], { type: 'audio/wav' });
}

export function formatSampleTime(seconds: number): string {
	if (!Number.isFinite(seconds)) return '0:00.000';
	const minutes = Math.floor(seconds / 60);
	const remainder = (seconds % 60).toFixed(3).padStart(6, '0');
	return `${minutes}:${remainder}`;
}

function writeAscii(view: DataView, offset: number, value: string) {
	for (let index = 0; index < value.length; index++) {
		view.setUint8(offset + index, value.charCodeAt(index));
	}
}
