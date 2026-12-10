import type { SavedGridV5, SaveFile } from '$lib';

// Changes since V5:
// - Sample trims are stored as non-destructive playback offsets.
// - Each hit can store an optional volume multiplier.
export type SaveFileV6 = SaveFile & {
	type: 'savefile';
	version: 6;
	name: string;
	instruments: SavedInstrumentV5[];
	grids: SavedGridV5[];
};

export type SavedInstrumentV5 = {
	type: 'instrument';
	version: 5;
	id: string;
	name: string;
	gridIndex: number;
	hits: SavedHitV2[];
	volume: number;
};

export type SavedHitV2 = {
	type: 'hit';
	version: 2;
	id: string;
	key: string;
	description: string;
	audio_file_name: string;
	volume_multiplier?: number;
	trim_start_seconds?: number;
	trim_end_seconds?: number;
};
