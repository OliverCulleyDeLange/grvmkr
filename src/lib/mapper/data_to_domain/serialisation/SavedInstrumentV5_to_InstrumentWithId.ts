import type { SavedInstrumentV5 } from '$lib/data/types/serialisation/savefile_v6';
import { mapSavedHitV2ToHitTypeWithId } from './SavedHitV2_to_HitTypeWithId';
import { SvelteMap } from 'svelte/reactivity';
import type { HitId, HitTypeWithId, InstrumentWithId } from '$lib/domain/types/instrument_domain';

export function mapSavedInstrumentsV5ToInstrumentWithIds(
	instruments: SavedInstrumentV5[]
): InstrumentWithId[] {
	if (!Array.isArray(instruments)) throw new Error('file is missing its instruments list');
	return instruments.map((instrument) => {
		if (!instrument || !Array.isArray(instrument.hits)) {
			const label = instrument?.name ?? instrument?.id ?? 'unknown';
			throw new Error(`instrument "${label}" is missing its hits list`);
		}
		const hitTypes: Map<HitId, HitTypeWithId> = new SvelteMap(
			instrument.hits.map((savedHit) => {
				const hit = mapSavedHitV2ToHitTypeWithId(savedHit);
				return [hit.id, hit];
			})
		);
		return {
			id: instrument.id,
			gridIndex: instrument.gridIndex,
			name: instrument.name,
			muted: false,
			soloed: false,
			hitTypes
		};
	});
}
