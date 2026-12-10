import { describe, expect, it, vi } from 'vitest';
import { AudioDb } from '$lib/data/db/indexed_db/audio_db';
import type { InstrumentWithId } from '$lib/domain/types/instrument_domain';
import { InstrumentStore } from './instrument_store.svelte';

describe('InstrumentStore built-in samples', () => {
	it('downloads a referenced built-in sample when replacing imported instruments', async () => {
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValue(
				new Response(new Blob(['cowbell'], { type: 'audio/mpeg' }), { status: 200 })
			);
		const store = new InstrumentStore(vi.fn());

		await store.replaceInstruments([instrumentWithSample('cowbell.mp3')]);

		expect(fetchMock).toHaveBeenCalledWith('./mp3/cowbell.mp3');
		await expect(new AudioDb().audioExists('cowbell.mp3')).resolves.toBe(true);
	});

	it('does not try to download user-provided sample names from the app bundle', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch');
		const store = new InstrumentStore(vi.fn());

		await store.replaceInstruments([instrumentWithSample('my-recording.wav')]);

		expect(fetchMock).not.toHaveBeenCalled();
	});
});

function instrumentWithSample(audioFileName: string): InstrumentWithId {
	return {
		id: 'instrument-cowbell',
		name: 'Cowbell',
		gridIndex: 0,
		muted: false,
		soloed: false,
		hitTypes: new Map([
			[
				'hit-cowbell',
				{
					id: 'hit-cowbell',
					key: 'B',
					description: 'Bell',
					audioFileName
				}
			]
		])
	};
}
