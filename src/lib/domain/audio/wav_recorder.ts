import { encodePcmChannelsAsWav } from './sample_trimmer';

export class WavRecorder {
	private audioContext: AudioContext | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private processor: ScriptProcessorNode | null = null;
	private silentGain: GainNode | null = null;
	private chunks: Float32Array[] = [];
	private sampleRate = 0;

	static isSupported(): boolean {
		const AudioCtx =
			window.AudioContext ||
			(window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		const prototype = AudioCtx?.prototype as unknown as Record<string, unknown> | undefined;
		return Boolean(
			AudioCtx &&
				typeof prototype?.createMediaStreamSource === 'function' &&
				typeof prototype.createScriptProcessor === 'function'
		);
	}

	// Create and resume the context during the original button click. Waiting until after
	// a first-time microphone permission prompt can lose browser user activation and leave
	// the context suspended, producing a silent first take.
	async prepare(): Promise<void> {
		if (this.audioContext) return;
		const AudioCtx =
			window.AudioContext ||
			(window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtx) throw new Error('Web Audio is not supported by this browser');

		this.audioContext = new AudioCtx();
		this.sampleRate = this.audioContext.sampleRate;
		this.chunks = [];
		if (this.audioContext.state === 'suspended') await this.audioContext.resume();
		if (this.audioContext.state !== 'running') {
			throw new Error(`Audio recording context did not start (${this.audioContext.state})`);
		}
	}

	async start(stream: MediaStream): Promise<void> {
		await this.prepare();
		const audioContext = this.audioContext!;
		this.source = audioContext.createMediaStreamSource(stream);
		this.processor = audioContext.createScriptProcessor(4096, 1, 1);
		this.silentGain = audioContext.createGain();
		this.silentGain.gain.value = 0;
		this.processor.onaudioprocess = (event) => {
			this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
		};
		this.source.connect(this.processor);
		this.processor.connect(this.silentGain);
		this.silentGain.connect(audioContext.destination);
	}

	async stop(): Promise<Blob> {
		const samples = concatenateChunks(this.chunks);
		const sampleRate = this.sampleRate;
		await this.cleanup();
		return encodePcmChannelsAsWav([samples], sampleRate);
	}

	async cancel(): Promise<void> {
		this.chunks = [];
		await this.cleanup();
	}

	private async cleanup() {
		if (this.processor) this.processor.onaudioprocess = null;
		this.source?.disconnect();
		this.processor?.disconnect();
		this.silentGain?.disconnect();
		this.source = null;
		this.processor = null;
		this.silentGain = null;
		const context = this.audioContext;
		this.audioContext = null;
		if (context && context.state !== 'closed') await context.close();
	}
}

function concatenateChunks(chunks: Float32Array[]): Float32Array {
	const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
	const samples = new Float32Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		samples.set(chunk, offset);
		offset += chunk.length;
	}
	return samples;
}
