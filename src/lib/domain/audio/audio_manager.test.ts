import { describe, expect, it } from 'vitest';
import type { HitTypeWithId } from '$lib/domain/types/instrument_domain';
import { defaultInstruments } from '$lib/domain/model/default_instruments';
import { effectiveHitVolume } from './audio_manager';

function hit(volumeMultiplier?: number): HitTypeWithId {
	return {
		id: 'hit-1',
		key: 'x',
		description: 'Ghost',
		audioFileName: 'sample.mp3',
		volumeMultiplier
	};
}

describe('effectiveHitVolume', () => {
	it('uses the instrument volume when a hit has no multiplier', () => {
		expect(effectiveHitVolume(hit(), 0.8)).toBe(0.8);
	});

	it('applies a hit multiplier to the instrument volume', () => {
		expect(effectiveHitVolume(hit(0.5), 0.8)).toBe(0.4);
	});

	it('defines the Repinique ghost as the normal sample at half volume', () => {
		const repinique = defaultInstruments.find((instrument) => instrument.name === 'Repinique');
		const accent = repinique?.hitTypes.find((candidate) => candidate.key === 'X');
		const ghost = repinique?.hitTypes.find((candidate) => candidate.key === 'x');

		expect(ghost).toMatchObject({
			description: 'Ghost',
			audioFileName: accent?.audioFileName,
			volumeMultiplier: 0.5
		});
	});
});
