import { describe, expect, it } from 'vitest';
import { mapHitDtoToHitTypeWithId } from './data_to_domain/instrument_dto_to_instrument';
import { mapHitTypeToHitDto } from './domain_to_data/instrument_to_instrument_dto';

describe('HitDto round-trip', () => {
	it('preserves the per-sample volume multiplier', () => {
		const restored = mapHitDtoToHitTypeWithId(
			mapHitTypeToHitDto({
				id: 'hit-1',
				key: 'x',
				description: 'Ghost',
				audioFileName: 'repinique_hit.mp3',
				volumeMultiplier: 0.5
			})
		);

		expect(restored.volumeMultiplier).toBe(0.5);
	});
});
