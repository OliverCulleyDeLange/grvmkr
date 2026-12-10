import type { HitId, InstrumentHit, InstrumentId } from '$lib';

// Instrument UI Events
export type InstrumentEvents =
	| RemoveInstrument
	| AddInstrument
	| RenameInstrument
	| MoveUp
	| MoveDown
	| AddHit
	| ChangeSample
	| ChangeSampleTrim
	| ChangeHitVolume
	| ChangeHitKey
	| ChangeHitDescription
	| RemoveHit
	| PlayHit;

export enum InstrumentEvent {
	RemoveInstrument = 'RemoveInstrument',
	AddInstrument = 'AddInstrument',
	RenameInstrument = 'RenameInstrument',
	MoveUp = 'MoveUp',
	MoveDown = 'MoveDown',
	AddHit = 'AddHit',
	ChangeHitKey = 'ChangeHitKey',
	ChangeHitDescription = 'ChangeHitDescription',
	ChangeSample = 'ChangeSample',
	ChangeSampleTrim = 'ChangeSampleTrim',
	ChangeHitVolume = 'ChangeHitVolume',
	RemoveHit = 'RemoveHit',
	PlayHit = 'PlayHit'
}

export type RemoveInstrument = {
	event: InstrumentEvent.RemoveInstrument;
	instrumentId: InstrumentId;
};
export type AddInstrument = {
	event: InstrumentEvent.AddInstrument;
};
export type RenameInstrument = {
	event: InstrumentEvent.RenameInstrument;
	instrumentId: InstrumentId;
	newName: string;
};
export type MoveUp = {
	event: InstrumentEvent.MoveUp;
	instrumentId: InstrumentId;
};
export type MoveDown = {
	event: InstrumentEvent.MoveDown;
	instrumentId: InstrumentId;
};

export type AddHit = {
	event: InstrumentEvent.AddHit;
	instrumentId: InstrumentId;
};

export type ChangeSample = {
	event: InstrumentEvent.ChangeSample;
	instrumentId: InstrumentId;
	hitId: HitId;
	file: File;
};

export type ChangeSampleTrim = {
	event: InstrumentEvent.ChangeSampleTrim;
	instrumentId: InstrumentId;
	hitId: HitId;
	startSeconds: number;
	endSeconds: number;
};

export type ChangeHitVolume = {
	event: InstrumentEvent.ChangeHitVolume;
	instrumentId: InstrumentId;
	hitId: HitId;
	volumeMultiplier: number;
};

export type ChangeHitKey = {
	event: InstrumentEvent.ChangeHitKey;
	instrumentId: InstrumentId;
	hitId: HitId;
	newKey: string;
};

export type ChangeHitDescription = {
	event: InstrumentEvent.ChangeHitDescription;
	instrumentId: InstrumentId;
	hitId: HitId;
	description: string;
};

export type RemoveHit = {
	event: InstrumentEvent.RemoveHit;
	instrumentId: InstrumentId;
	hitId: HitId;
};
export type PlayHit = {
	event: InstrumentEvent.PlayHit;
	instrumentHit: InstrumentHit;
};
