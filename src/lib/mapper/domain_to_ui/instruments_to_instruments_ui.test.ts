import { describe, expect, it } from 'vitest';
import type { InstrumentWithId } from '$lib';
import { mapInstrumentsUi } from './instruments_to_instruments_ui';

describe('mapInstrumentsUi', () => {
	it('keeps the stored audio key while shortening only the displayed filename', () => {
		const storedKey = 'hit-1--grvmkr--uuid--grvmkr--recording.wav';
		const instrument: InstrumentWithId = {
			id: 'instrument-1',
			name: 'Drum',
			gridIndex: 0,
			muted: false,
			soloed: false,
			hitTypes: new Map([
				[
					'hit-1',
					{
						id: 'hit-1',
						key: 'X',
						description: 'Hit',
						audioFileName: storedKey,
						volumeMultiplier: 0.5
					}
				]
			])
		};

		const hit = mapInstrumentsUi(new Map([[instrument.id, instrument]])).instruments[0].hitTypes[0];

		expect(hit.audioFileKey).toBe(storedKey);
		expect(hit.audioFileName).toBe('recording.wav');
		expect(hit.volumeMultiplier).toBe(0.5);
	});
});
