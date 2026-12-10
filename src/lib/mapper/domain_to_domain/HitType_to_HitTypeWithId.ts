import type { HitType, HitTypeWithId } from '../../domain/types/instrument_domain';

export function mapHitTypeToHitTypeWithId(hitId: string, hit: HitType): HitTypeWithId {
	const hitWithId: HitTypeWithId = {
		id: hitId,
		key: hit.key,
		description: hit.description,
		audioFileName: hit.audioFileName,
		volumeMultiplier: hit.volumeMultiplier,
		trimStartSeconds: hit.trimStartSeconds,
		trimEndSeconds: hit.trimEndSeconds
	};
	return hitWithId;
}
