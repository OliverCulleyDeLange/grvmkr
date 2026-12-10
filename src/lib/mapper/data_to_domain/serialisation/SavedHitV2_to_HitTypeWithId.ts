import type { SavedHitV2 } from '$lib/data/types/serialisation/savefile_v6';
import type { HitTypeWithId } from '$lib/domain/types/instrument_domain';

export function mapSavedHitV2ToHitTypeWithId(savedHit: SavedHitV2): HitTypeWithId {
	return {
		id: savedHit.id,
		key: savedHit.key,
		description: savedHit.description,
		audioFileName: savedHit.audio_file_name,
		trimStartSeconds: savedHit.trim_start_seconds,
		trimEndSeconds: savedHit.trim_end_seconds
	};
}
