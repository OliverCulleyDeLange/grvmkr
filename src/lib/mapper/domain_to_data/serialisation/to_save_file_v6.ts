import {
	serialiseToSaveFileV5,
	type InstrumentWithId,
	type Grid,
	type SaveFileV6,
	type SavedHitV2,
	type SavedInstrumentV5
} from '$lib';

export function serialiseToSaveFileV6(
	name: string,
	grids: Grid[],
	instruments: InstrumentWithId[],
	instrumentVolumes?: Record<string, number>
): SaveFileV6 {
	const previous = serialiseToSaveFileV5(name, grids, instruments, instrumentVolumes);
	const savedInstruments: SavedInstrumentV5[] = previous.instruments.map((instrument, index) => ({
		...instrument,
		version: 5,
		hits: [...instruments[index].hitTypes.values()].map(
			(hit): SavedHitV2 => ({
				type: 'hit',
				version: 2,
				id: hit.id,
				key: hit.key,
				description: hit.description ?? '',
				audio_file_name: hit.audioFileName,
				volume_multiplier: hit.volumeMultiplier,
				trim_start_seconds: hit.trimStartSeconds,
				trim_end_seconds: hit.trimEndSeconds
			})
		)
	}));

	return {
		...previous,
		version: 6,
		instruments: savedInstruments
	};
}
