import { describe, expect, it } from 'vitest';
import { SvelteMap } from 'svelte/reactivity';
import { parseSaveFile, type InstrumentWithId } from '$lib';
import { serialiseToSaveFileV6 } from './to_save_file_v6';

describe('serialiseToSaveFileV6', () => {
	it('round-trips non-destructive sample trim points', () => {
		const instrument: InstrumentWithId = {
			id: 'instrument-1',
			name: 'Drum',
			gridIndex: 0,
			muted: false,
			soloed: false,
			hitTypes: new SvelteMap([
				[
					'hit-1',
					{
						id: 'hit-1',
						key: 'X',
						description: 'Hit',
						audioFileName: 'recording.wav',
						volumeMultiplier: 0.5,
						trimStartSeconds: 0.125,
						trimEndSeconds: 0.875
					}
				]
			])
		};

		const saved = serialiseToSaveFileV6('groove', [], [instrument]);
		expect(saved.version).toBe(6);
		expect(saved.instruments[0].hits[0]).toMatchObject({
			volume_multiplier: 0.5,
			trim_start_seconds: 0.125,
			trim_end_seconds: 0.875
		});

		const loaded = parseSaveFile(JSON.stringify(saved));
		expect(loaded.instruments.get('instrument-1')?.hitTypes.get('hit-1')).toMatchObject({
			audioFileName: 'recording.wav',
			volumeMultiplier: 0.5,
			trimStartSeconds: 0.125,
			trimEndSeconds: 0.875
		});
	});
});
