import type { HitTypeWithId } from './instrument_domain';

export type OnProblemEvent = (event: ProblemEvents) => void;

export type ProblemEvents =
	| DatabaseError
	| DebugLog
	| MissingSampleAudio
	| LoadedNonGrooveFile
	| LoadedInvalidGrooveFile
	| Mp3ExportFailed;

export enum ProblemEvent {
	MissingSampleAudio = 'MissingSampleAudio',
	DatabaseError = 'DatabaseError',
	LoadedNonGrooveFile = 'LoadedNonGrooveFile',
	LoadedInvalidGrooveFile = 'LoadedInvalidGrooveFile',
	Mp3ExportFailed = 'Mp3ExportFailed',
	DebugLog = 'DebugLog'
}

export type MissingSampleAudio = {
	event: ProblemEvent.MissingSampleAudio;
	hit: HitTypeWithId;
};

export type DatabaseError = {
	event: ProblemEvent.DatabaseError;
	doingWhat: string;
	error: string;
};

export type LoadedNonGrooveFile = {
	event: ProblemEvent.LoadedNonGrooveFile;
	fileName: string;
};

export type LoadedInvalidGrooveFile = {
	event: ProblemEvent.LoadedInvalidGrooveFile;
	fileName: string;
	reason: string;
};

export type Mp3ExportFailed = {
	event: ProblemEvent.Mp3ExportFailed;
	reason: string;
};

export type DebugLog = {
	event: ProblemEvent.DebugLog;
	msg: string;
};
