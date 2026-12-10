import {
	defaultHitType,
	type CellToolsRepositoryI,
	type FileRepositoryI,
	type GridRepositoryI,
	type InstrumentId,
	type InstrumentRepositoryI
} from '$lib';
import { syncInstruments } from './sync';

export async function addHitUseCase(
	instrumentId: InstrumentId,
	fileStore: FileRepositoryI,
	gridStore: GridRepositoryI,
	instrumentStore: InstrumentRepositoryI,
	cellToolsStore: CellToolsRepositoryI
) {
	const instrument = instrumentStore.getInstruments().get(instrumentId);
	const keys = instrument ? [...instrument.hitTypes.values()].map((hit) => hit.key) : [];
	await instrumentStore.addHit({ ...defaultHitType, key: nextAvailableHitKey(keys) }, instrumentId);
	await syncInstruments(fileStore, gridStore, instrumentStore, cellToolsStore);
}

export function nextAvailableHitKey(existingKeys: string[]): string {
	if (existingKeys.length === 0) return defaultHitType.key;
	const used = new Set(existingKeys);
	const previousKey = existingKeys.at(-1) ?? defaultHitType.key;
	const previousLetter = previousKey.match(/[a-zA-Z](?!.*[a-zA-Z])/)?.[0] ?? 'X';
	const lowerCase = previousLetter === previousLetter.toLowerCase();
	const alphabetStart = lowerCase ? 'a'.charCodeAt(0) : 'A'.charCodeAt(0);
	let offset = previousLetter.toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0);

	for (let attempt = 0; attempt < 26; attempt++) {
		offset = (offset + 1) % 26;
		const candidate = String.fromCharCode(alphabetStart + offset);
		if (!used.has(candidate)) return candidate;
	}

	let suffix = 2;
	while (used.has(`${previousLetter}${suffix}`)) suffix++;
	return `${previousLetter}${suffix}`;
}
