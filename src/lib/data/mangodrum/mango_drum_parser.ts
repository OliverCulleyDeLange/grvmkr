import { generateFileId } from '$lib/domain/model/default_file';
import { generateGridId } from '$lib/domain/model/default_grid';
import { defaultInstruments } from '$lib/domain/model/default_instruments';
import type { GrvMkrFile } from '$lib/domain/types/file_domain';
import type { Grid, GridCell, GridRow } from '$lib/domain/types/grid_domain';
import type {
	HitId,
	HitTypeWithId,
	InstrumentId,
	InstrumentWithId
} from '$lib/domain/types/instrument_domain';

const ABSOLUTE_DATABASE_MAGIC = 'ABS0LUTEDATABASE';
const DISK_PAGE_HEADER_OFFSET = 0x17c;
const DISK_PAGE_HEADER_SIZE = 40;
const PAGE_DATA_OFFSET = DISK_PAGE_HEADER_OFFSET + DISK_PAGE_HEADER_SIZE;
const PAGE_TYPE_TABLE_LIST = 6;
const PAGE_TYPE_DATA = 10;
const PAGE_TYPE_BLOB = 11;
const FREED_PAGE_STATE = 0x7fffffff;
const TABLE_LIST_ENTRY_SIZE = 272;
const MAX_CATALOG_PAGES = 64;
const MAX_TABLES = 4096;
const MAX_SECTIONS = 512;
const MAX_INSTRUMENTS = 128;
const MAX_CELLS_PER_SECTION = 16_384;
const MAX_INTERNAL_FILE_SIZE = 16 * 1024 * 1024;
const MAX_MEMO_SIZE = 4 * 1024 * 1024;

type TableInfo = {
	name: string;
	id: number;
};

type PageHeader = {
	state: number;
	type: number;
	nextPage: number;
	objectId: number;
};

type BlobRef = {
	page: number;
	item: number;
};

type FieldKind = 'string' | 'int16' | 'int32' | 'boolean' | 'memo';

type Field = {
	name: string;
	kind: FieldKind;
	size?: number;
};

type MangoSection = {
	number: number;
	title: string;
	bars: number;
	bpm: number;
	signatureTop: number;
	signatureBottom: number;
};

type MangoSectionRow = {
	instrument: string;
	pattern: MangoPatternCell[];
	volume: number;
};

type MangoPatternCell = {
	key: string;
	span: number;
};

type DecodedSection = MangoSection & {
	rows: MangoSectionRow[];
	cellCount: number;
	beatDivisions: number;
};

type InstrumentDraft = {
	name: string;
	keys: string[];
	keySet: Set<string>;
	volumes: number[];
};

const CONFIG_FIELDS: Field[] = [
	{ name: 'series', kind: 'string', size: 75 },
	{ name: 'title', kind: 'string', size: 75 },
	{ name: 'copyright', kind: 'string', size: 50 },
	{ name: 'information', kind: 'memo' },
	{ name: 'versionMajor', kind: 'int16' },
	{ name: 'versionMinor', kind: 'int16' },
	{ name: 'style', kind: 'string', size: 50 },
	{ name: 'ebook', kind: 'boolean' }
];

const SECTIONS_FIELDS: Field[] = [
	{ name: 'number', kind: 'int16' },
	{ name: 'title', kind: 'string', size: 50 },
	{ name: 'loop', kind: 'boolean' },
	{ name: 'bars', kind: 'int16' },
	{ name: 'bpm', kind: 'int32' },
	{ name: 'signatureTop', kind: 'int16' },
	{ name: 'signatureBottom', kind: 'int16' },
	{ name: 'overlay', kind: 'memo' },
	{ name: 'information', kind: 'memo' }
];

const SECTION_FIELDS: Field[] = [
	{ name: 'instrument', kind: 'string', size: 30 },
	{ name: 'set', kind: 'string', size: 31 },
	{ name: 'altInstrument', kind: 'string', size: 30 },
	{ name: 'pattern', kind: 'memo' },
	{ name: 'hands', kind: 'memo' },
	{ name: 'volume', kind: 'int32' },
	{ name: 'panning', kind: 'int32' }
];

/**
 * Reads the unencrypted Absolute Database subset used by Mango Drum v3 .grid files.
 * Mango stores composition metadata in Config/Sections tables and each notation
 * section in a SectionN table. Audio files are deliberately not imported: Mango
 * grids may reference machine-local instrument sets which are not embedded in the
 * composition.
 */
export async function parseMangoDrumFile(
	buffer: ArrayBuffer,
	sourceFileName = 'Mango Drum import.grid'
): Promise<GrvMkrFile> {
	const database = new MangoAbsoluteDatabase(new Uint8Array(buffer));
	const tables = await database.tables();
	const tableByName = new Map(tables.map((table) => [table.name.toLowerCase(), table]));

	const configTable = requiredTable(tableByName, 'Config');
	const sectionsTable = requiredTable(tableByName, 'Sections');
	const config = database.records(configTable, CONFIG_FIELDS)[0];
	if (!config) throw new Error('Mango Drum file has no Config record');

	const sectionRecords = database.records(sectionsTable, SECTIONS_FIELDS);
	if (sectionRecords.length === 0) throw new Error('Mango Drum file has no sections');
	if (sectionRecords.length > MAX_SECTIONS) {
		throw new Error(`Mango Drum file has too many sections (${sectionRecords.length})`);
	}

	const sections: DecodedSection[] = [];
	for (const record of sectionRecords) {
		const section = readSection(record);
		const sectionTable = requiredTable(tableByName, `Section${section.number}`);
		const rows = await readSectionRows(database, sectionTable);
		sections.push(decodeSection(section, rows));
	}
	sections.sort((a, b) => a.number - b.number);

	const drafts = collectInstrumentDrafts(sections);
	if (drafts.length === 0) throw new Error('Mango Drum file contains no instruments');
	if (drafts.length > MAX_INSTRUMENTS) {
		throw new Error(`Mango Drum file has too many instruments (${drafts.length})`);
	}

	const instruments = buildInstruments(drafts);
	const instrumentMap = new Map(instruments.map((instrument) => [instrument.id, instrument]));
	const instrumentsByName = new Map(instruments.map((instrument) => [instrument.name, instrument]));
	const grids = sections.map((section, index) =>
		buildGrid(section, index, instruments, instrumentsByName)
	);
	const instrumentVolumes = buildInstrumentVolumes(drafts, instrumentsByName);
	const title = stringValue(config.title) || sourceFileName.replace(/\.grid$/i, '');

	return {
		id: generateFileId(),
		name: title,
		grids: new Map(grids.map((grid) => [grid.id, grid])),
		instruments: instrumentMap,
		instrumentVolumes
	};
}

function requiredTable(tables: Map<string, TableInfo>, name: string): TableInfo {
	const table = tables.get(name.toLowerCase());
	if (!table) throw new Error(`Mango Drum file is missing its ${name} table`);
	return table;
}

function readSection(record: Record<string, unknown>): MangoSection {
	const number = positiveInteger(record.number, 'section number');
	const bars = positiveInteger(record.bars, `bar count for section ${number}`);
	const bpm = positiveInteger(record.bpm, `tempo for section ${number}`);
	const signatureTop = positiveInteger(record.signatureTop, `time signature for section ${number}`);
	const signatureBottom = positiveInteger(
		record.signatureBottom,
		`time signature for section ${number}`
	);

	return {
		number,
		title: stringValue(record.title) || `Section ${number}`,
		bars,
		bpm,
		signatureTop,
		signatureBottom
	};
}

async function readSectionRows(
	database: MangoAbsoluteDatabase,
	table: TableInfo
): Promise<MangoSectionRow[]> {
	const records = database.records(table, SECTION_FIELDS);
	const rows: MangoSectionRow[] = [];
	const names = new Set<string>();

	for (const record of records) {
		const instrument = stringValue(record.instrument).trim();
		if (!instrument) continue;
		if (names.has(instrument)) {
			throw new Error(`Mango Drum section contains duplicate instrument "${instrument}"`);
		}
		names.add(instrument);

		const patternRef = blobRefValue(record.pattern);
		const patternText = patternRef ? await database.memo(patternRef) : '';
		rows.push({
			instrument,
			pattern: splitPattern(patternText),
			volume: numberValue(record.volume)
		});
	}

	return rows;
}

function splitPattern(pattern: string): MangoPatternCell[] {
	if (!pattern) return [];
	const tokens = pattern.split('|');
	if (pattern.endsWith('|')) tokens.pop();

	let coveredCells = 0;
	return tokens.map((rawToken, index) => {
		const token = rawToken.trim();
		if (coveredCells > 0) {
			coveredCells--;
			return { key: '', span: 0 };
		}

		// Mango prefixes a merged cell with its width: "1XX" is one cell
		// containing XX, while "2OOO|0" is a two-cell span containing OOO and
		// a zero continuation marker. A bare numeric token remains a real hit.
		const encoded = token.match(/^([1-9]\d*)(.+)$/);
		if (encoded) {
			const span = Number(encoded[1]);
			const continuation = tokens.slice(index + 1, index + span);
			if (
				span >= 1 &&
				index + span <= tokens.length &&
				(span === 1 || continuation.every((value) => value.trim() === '0'))
			) {
				coveredCells = span - 1;
				return { key: encoded[2], span };
			}
		}
		return { key: token, span: 1 };
	});
}

function decodeSection(section: MangoSection, rows: MangoSectionRow[]): DecodedSection {
	const nonEmptyLengths = rows.map((row) => row.pattern.length).filter((length) => length > 0);
	const baseCellCount = section.bars * section.signatureTop;
	const cellCount = nonEmptyLengths.length > 0 ? Math.max(...nonEmptyLengths) : baseCellCount * 4;
	if (cellCount > MAX_CELLS_PER_SECTION) {
		throw new Error(`Mango Drum section "${section.title}" has too many cells (${cellCount})`);
	}
	if (cellCount % baseCellCount !== 0) {
		throw new Error(
			`Mango Drum section "${section.title}" has ${cellCount} cells, which does not fit its ${section.signatureTop}/${section.signatureBottom} time signature`
		);
	}
	for (const row of rows) {
		if (row.pattern.length > 0 && row.pattern.length !== cellCount) {
			throw new Error(`Mango Drum section "${section.title}" has inconsistent pattern lengths`);
		}
	}

	return {
		...section,
		rows,
		cellCount,
		beatDivisions: cellCount / baseCellCount
	};
}

function collectInstrumentDrafts(sections: DecodedSection[]): InstrumentDraft[] {
	const drafts = new Map<string, InstrumentDraft>();
	for (const section of sections) {
		for (const row of section.rows) {
			let draft = drafts.get(row.instrument);
			if (!draft) {
				draft = {
					name: row.instrument,
					keys: [],
					keySet: new Set(),
					volumes: []
				};
				drafts.set(row.instrument, draft);
			}
			draft.volumes.push(row.volume);
			for (const cell of row.pattern) {
				for (const key of expandRepeatedHitKey(cell.key)) {
					if (draft.keySet.has(key)) continue;
					draft.keySet.add(key);
					draft.keys.push(key);
				}
			}
		}
	}
	return [...drafts.values()];
}

function buildInstruments(drafts: InstrumentDraft[]): InstrumentWithId[] {
	return drafts.map((draft, index) => {
		const id = `instrument_${crypto.randomUUID()}`;
		const hitTypes = new Map<HitId, HitTypeWithId>();
		for (const key of draft.keys) {
			const hit = buildHit(draft.name, key);
			hitTypes.set(hit.id, hit);
		}
		return {
			id,
			name: draft.name,
			gridIndex: index,
			muted: false,
			soloed: false,
			hitTypes
		};
	});
}

function buildHit(instrumentName: string, key: string): HitTypeWithId {
	const sample = defaultSampleFor(instrumentName, key);
	return {
		id: `hit_${crypto.randomUUID()}`,
		key,
		description: sample?.description ?? '',
		audioFileName: sample?.audioFileName ?? '',
		volumeMultiplier: sample?.volumeMultiplier
	};
}

function defaultSampleFor(instrumentName: string, key: string) {
	const aliases: Record<string, string> = {
		'high surdo': 'Surdo H',
		'middle surdo': 'Surdo M',
		'low surdo': 'Surdo L'
	};
	const targetName = aliases[instrumentName.toLowerCase()] ?? instrumentName;
	const config = defaultInstruments.find(
		(instrument) => instrument.name.toLowerCase() === targetName.toLowerCase()
	);
	if (!config) return undefined;

	const mappedKey = targetName.startsWith('Surdo ') && key === 'O' ? 'X' : key;
	return config.hitTypes.find((hit) => hit.key === mappedKey);
}

function buildGrid(
	section: DecodedSection,
	index: number,
	instruments: InstrumentWithId[],
	instrumentsByName: Map<string, InstrumentWithId>
): Grid {
	const sectionRows = new Map(section.rows.map((row) => [row.instrument, row]));
	const rows: GridRow[] = instruments.map((instrument) => {
		const pattern = sectionRows.get(instrument.name)?.pattern ?? [];
		const hitsByKey = new Map([...instrument.hitTypes.values()].map((hit) => [hit.key, hit]));
		const cells: GridCell[] = Array.from({ length: section.cellCount }, (_, cellIndex) => {
			const patternCell = pattern[cellIndex];
			const hits = expandRepeatedHitKey(patternCell?.key ?? '').flatMap((key) => {
				const hit = hitsByKey.get(key);
				return hit ? [{ instrumentId: instrument.id, hitId: hit.id }] : [];
			});
			return {
				cells_occupied: patternCell?.span ?? 1,
				hits
			};
		});
		return { instrument, cells };
	});

	// Accessing the map here also asserts that every section row resolved to a
	// global instrument; collectInstrumentDrafts is responsible for creating it.
	for (const row of section.rows) {
		if (!instrumentsByName.has(row.instrument)) {
			throw new Error(`Could not create Mango Drum instrument "${row.instrument}"`);
		}
	}

	return {
		id: generateGridId(),
		index,
		config: {
			name: section.title,
			bpm: section.bpm,
			bars: section.bars,
			beatsPerBar: section.signatureTop,
			beatDivisions: section.beatDivisions,
			repetitions: 1
		},
		rows,
		msPerBeatDivision: 60_000 / section.bpm / section.beatDivisions,
		gridCols: section.cellCount,
		toolsExpanded: false
	};
}

function expandRepeatedHitKey(key: string): string[] {
	if (!key) return [];
	const first = key[0];
	return key.length > 1 && [...key].every((character) => character === first)
		? Array.from({ length: key.length }, () => first)
		: [key];
}

function buildInstrumentVolumes(
	drafts: InstrumentDraft[],
	instrumentsByName: Map<string, InstrumentWithId>
): Record<InstrumentId, number> {
	return Object.fromEntries(
		drafts.map((draft) => {
			const instrument = instrumentsByName.get(draft.name)!;
			const average =
				draft.volumes.length > 0
					? draft.volumes.reduce((sum, volume) => sum + volume, 0) / draft.volumes.length
					: 0;
			// Mango stores attenuation in hundredths of a decibel. Convert dB to
			// GrvMkr's linear 0-1 gain and clamp malformed positive values.
			const linearGain = Math.pow(10, average / 2000);
			return [instrument.id, Math.max(0, Math.min(1, linearGain))];
		})
	);
}

class MangoAbsoluteDatabase {
	private readonly view: DataView;
	private readonly pageSize: number;
	private readonly pageCount: number;
	private readonly decoder = new TextDecoder('windows-1252');

	constructor(private readonly bytes: Uint8Array) {
		if (bytes.byteLength < 76) throw new Error('Mango Drum file is truncated');
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const magic = new TextDecoder('ascii').decode(bytes.subarray(0, 16));
		if (magic !== ABSOLUTE_DATABASE_MAGIC) {
			throw new Error('Not a Mango Drum Absolute Database file');
		}
		this.pageSize = this.view.getUint16(26, true);
		this.pageCount = this.view.getInt32(30, true);
		const encrypted = this.view.getUint8(43) !== 0;
		if (encrypted) throw new Error('Password-protected Mango Drum files are not supported');
		if (this.pageSize < PAGE_DATA_OFFSET || this.pageCount <= 0) {
			throw new Error('Mango Drum file has invalid database geometry');
		}
		const requiredSize = this.pageCount * this.pageSize + DISK_PAGE_HEADER_OFFSET;
		if (!Number.isSafeInteger(requiredSize) || requiredSize > bytes.byteLength) {
			throw new Error('Mango Drum file is truncated');
		}
	}

	async tables(): Promise<TableInfo[]> {
		let catalogPage = -1;
		for (let page = 0; page < this.pageCount; page++) {
			if (this.pageHeader(page)?.type === PAGE_TYPE_TABLE_LIST) {
				catalogPage = page;
				break;
			}
		}
		if (catalogPage < 0) throw new Error('Mango Drum file has no table catalog');

		const chain: Uint8Array[] = [];
		const visited = new Set<number>();
		let page = catalogPage;
		let wanted = Number.POSITIVE_INFINITY;
		let collected = 0;
		while (page >= 0 && collected < wanted) {
			if (visited.has(page) || visited.size >= MAX_CATALOG_PAGES) {
				throw new Error('Mango Drum table catalog is malformed');
			}
			visited.add(page);
			const data = this.pageData(page);
			chain.push(data);
			collected += data.length;
			if (!Number.isFinite(wanted)) {
				const headerSize = data[0];
				const storedSize = this.readUint32(data, 1);
				wanted = headerSize + storedSize;
				if (wanted > MAX_INTERNAL_FILE_SIZE) {
					throw new Error('Mango Drum table catalog is too large');
				}
			}
			page = this.pageHeader(page)?.nextPage ?? -1;
		}
		if (collected < wanted) throw new Error('Mango Drum table catalog is truncated');

		const stored = concatBytes(chain, collected).subarray(0, wanted);
		const raw = await this.internalFile(stored);
		if (raw.length % TABLE_LIST_ENTRY_SIZE !== 0) {
			throw new Error('Mango Drum table catalog has an invalid length');
		}
		const count = raw.length / TABLE_LIST_ENTRY_SIZE;
		if (count > MAX_TABLES) throw new Error('Mango Drum file has too many tables');

		const tables: TableInfo[] = [];
		for (let index = 0; index < count; index++) {
			const entry = raw.subarray(
				index * TABLE_LIST_ENTRY_SIZE,
				(index + 1) * TABLE_LIST_ENTRY_SIZE
			);
			const nameLength = entry[0];
			const name = this.decoder.decode(entry.subarray(1, 1 + nameLength));
			tables.push({ name, id: this.readInt32(entry, 256) });
		}
		return tables;
	}

	records(table: TableInfo, fields: Field[]): Record<string, unknown>[] {
		const fieldSizes = fields.map(fieldSize);
		const fieldDataSize = fieldSizes.reduce((sum, size) => sum + size, 0);
		const nullFlagBytes = Math.ceil(fields.length / 8);
		const recordSize = nullFlagBytes + fieldDataSize;
		const payloadSize = this.pageSize - DISK_PAGE_HEADER_SIZE;
		let recordsPerPage = Math.floor(payloadSize / recordSize);
		while (
			recordsPerPage > 0 &&
			Math.ceil(recordsPerPage / 8) + recordsPerPage * recordSize > payloadSize
		) {
			recordsPerPage--;
		}
		const bitmapBytes = Math.ceil(recordsPerPage / 8);
		const records: Record<string, unknown>[] = [];

		for (let page = 0; page < this.pageCount; page++) {
			const header = this.pageHeader(page);
			if (
				!header ||
				header.type !== PAGE_TYPE_DATA ||
				header.objectId !== table.id ||
				header.state === FREED_PAGE_STATE
			) {
				continue;
			}
			const data = this.pageData(page);
			for (let slot = 0; slot < recordsPerPage; slot++) {
				if ((data[Math.floor(slot / 8)] & (1 << slot % 8)) === 0) continue;
				const start = bitmapBytes + slot * recordSize;
				const nullFlags = data.subarray(start, start + nullFlagBytes);
				let offset = start + nullFlagBytes;
				const record: Record<string, unknown> = {};
				fields.forEach((field, fieldIndex) => {
					const size = fieldSizes[fieldIndex];
					const raw = data.subarray(offset, offset + size);
					const isNull = (nullFlags[Math.floor(fieldIndex / 8)] & (1 << fieldIndex % 8)) !== 0;
					record[field.name] = isNull ? null : this.decodeField(field, raw);
					offset += size;
				});
				records.push(record);
			}
		}
		return records;
	}

	async memo(ref: BlobRef): Promise<string> {
		const data = await this.blob(ref);
		return this.decoder.decode(data);
	}

	private async blob(ref: BlobRef): Promise<Uint8Array> {
		if (ref.page <= 0 || ref.page >= this.pageCount) {
			throw new Error(`Mango Drum memo points to invalid page ${ref.page}`);
		}
		const header = this.pageHeader(ref.page);
		if (header?.type !== PAGE_TYPE_BLOB) {
			throw new Error(`Mango Drum memo page ${ref.page} is not a BLOB page`);
		}
		const data = this.pageData(ref.page);
		const itemCount = this.safeUint64(data, 0, 'BLOB item count');
		if (ref.item < 0 || ref.item >= itemCount) {
			throw new Error(`Mango Drum memo item ${ref.item} does not exist`);
		}

		let cursor = 24;
		let itemNumber = 0;
		let compressedSize = this.safeUint64(data, 8, 'BLOB size');
		let uncompressedSize = this.safeUint64(data, 16, 'BLOB size');
		for (let index = 0; index < itemCount; index++) {
			if (index > 0) {
				// Multi-item pages prefix every item after the first with its uint16
				// item number, a four-byte reserved value, then two uint64 sizes.
				if (cursor + 22 > data.length) throw new Error('Mango Drum BLOB page is truncated');
				itemNumber = this.readUint16(data, cursor);
				compressedSize = this.safeUint64(data, cursor + 6, 'BLOB size');
				uncompressedSize = this.safeUint64(data, cursor + 14, 'BLOB size');
				cursor += 22;
			}
			if (compressedSize > MAX_MEMO_SIZE || uncompressedSize > MAX_MEMO_SIZE) {
				throw new Error('Mango Drum memo is too large');
			}
			if (cursor + compressedSize > data.length) {
				throw new Error('Mango Drum BLOB page is truncated');
			}
			if (itemNumber === ref.item) {
				const stored = data.slice(cursor, cursor + compressedSize);
				return compressedSize === uncompressedSize ? stored : inflate(stored, uncompressedSize);
			}
			cursor += compressedSize;
		}
		throw new Error(`Mango Drum memo item ${ref.item} was not found`);
	}

	private pageHeader(page: number): PageHeader | null {
		if (page < 0 || page >= this.pageCount) return null;
		const offset = page * this.pageSize + DISK_PAGE_HEADER_OFFSET;
		if (
			this.bytes[offset] !== 0x41 ||
			this.bytes[offset + 1] !== 0x42 ||
			this.bytes[offset + 2] !== 0x53 ||
			this.bytes[offset + 3] !== 0x50
		) {
			return null;
		}
		return {
			state: this.view.getInt32(offset + 4, true),
			type: this.view.getUint16(offset + 8, true),
			nextPage: this.view.getInt32(offset + 10, true),
			objectId: this.view.getInt32(offset + 22, true)
		};
	}

	private pageData(page: number): Uint8Array {
		const start = page * this.pageSize + PAGE_DATA_OFFSET;
		const end = start + this.pageSize - DISK_PAGE_HEADER_SIZE;
		if (page < 0 || page >= this.pageCount || end > this.bytes.length) {
			throw new Error(`Mango Drum page ${page} is truncated`);
		}
		return this.bytes.subarray(start, end);
	}

	private async internalFile(data: Uint8Array): Promise<Uint8Array> {
		if (data.length < 10) throw new Error('Mango Drum internal file is truncated');
		const headerSize = data[0];
		const storedSize = this.readUint32(data, 1);
		const uncompressedSize = this.readUint32(data, 5);
		const algorithm = data[9];
		if (headerSize < 10 || headerSize + storedSize > data.length) {
			throw new Error('Mango Drum internal file header is invalid');
		}
		const stored = data.slice(headerSize, headerSize + storedSize);
		if (algorithm === 0) return stored;
		if (algorithm === 1) return inflate(stored, uncompressedSize);
		throw new Error(`Unsupported Mango Drum compression algorithm ${algorithm}`);
	}

	private decodeField(field: Field, raw: Uint8Array): unknown {
		switch (field.kind) {
			case 'string': {
				const end = raw.indexOf(0);
				return this.decoder.decode(end >= 0 ? raw.subarray(0, end) : raw);
			}
			case 'int16':
				return this.readInt16(raw, 0);
			case 'int32':
				return this.readInt32(raw, 0);
			case 'boolean':
				return this.readUint16(raw, 0) !== 0;
			case 'memo':
				return { page: this.readInt32(raw, 0), item: this.readUint16(raw, 4) } satisfies BlobRef;
		}
	}

	private safeUint64(data: Uint8Array, offset: number, label: string): number {
		if (offset < 0 || offset + 8 > data.length) throw new Error(`Mango Drum ${label} is truncated`);
		const value = new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(
			offset,
			true
		);
		if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`Mango Drum ${label} is invalid`);
		return Number(value);
	}

	private readUint16(data: Uint8Array, offset: number): number {
		return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(offset, true);
	}

	private readInt16(data: Uint8Array, offset: number): number {
		return new DataView(data.buffer, data.byteOffset, data.byteLength).getInt16(offset, true);
	}

	private readUint32(data: Uint8Array, offset: number): number {
		return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(offset, true);
	}

	private readInt32(data: Uint8Array, offset: number): number {
		return new DataView(data.buffer, data.byteOffset, data.byteLength).getInt32(offset, true);
	}
}

function fieldSize(field: Field): number {
	switch (field.kind) {
		case 'string':
			return (field.size ?? 0) + 1;
		case 'int16':
		case 'boolean':
			return 2;
		case 'int32':
			return 4;
		case 'memo':
			return 6;
	}
}

async function inflate(stored: Uint8Array, expectedSize: number): Promise<Uint8Array> {
	if (typeof DecompressionStream === 'undefined') {
		throw new Error('This browser cannot decompress this Mango Drum file');
	}
	const stream = new Blob([stored as BlobPart])
		.stream()
		.pipeThrough(new DecompressionStream('deflate'));
	const result = new Uint8Array(await new Response(stream).arrayBuffer());
	if (result.length !== expectedSize)
		throw new Error('Mango Drum compressed data has the wrong size');
	return result;
}

function concatBytes(chunks: Uint8Array[], size: number): Uint8Array {
	const result = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		result.set(chunk, offset);
		offset += chunk.length;
	}
	return result;
}

function positiveInteger(value: unknown, label: string): number {
	const number = numberValue(value);
	if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid Mango Drum ${label}`);
	return number;
}

function numberValue(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function stringValue(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function blobRefValue(value: unknown): BlobRef | null {
	if (!value || typeof value !== 'object') return null;
	const ref = value as Partial<BlobRef>;
	return typeof ref.page === 'number' &&
		typeof ref.item === 'number' &&
		(ref.page !== 0 || ref.item !== 0)
		? { page: ref.page, item: ref.item }
		: null;
}
