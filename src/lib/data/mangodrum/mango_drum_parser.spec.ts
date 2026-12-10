import { describe, expect, it } from 'vitest';
import { parseMangoDrumFile } from './mango_drum_parser';

const PAGE_SIZE = 4096;
const PAGE_HEADER_OFFSET = 0x17c;
const PAGE_DATA_OFFSET = 0x1a4;
const PAGE_COUNT = 6;

type TestField =
	| { kind: 'string'; size: number }
	| { kind: 'int16' | 'boolean' }
	| { kind: 'int32' }
	| { kind: 'memo' };

type TestMemo = { page: number; item: number };

const configFields: TestField[] = [
	{ kind: 'string', size: 75 },
	{ kind: 'string', size: 75 },
	{ kind: 'string', size: 50 },
	{ kind: 'memo' },
	{ kind: 'int16' },
	{ kind: 'int16' },
	{ kind: 'string', size: 50 },
	{ kind: 'boolean' }
];

const sectionsFields: TestField[] = [
	{ kind: 'int16' },
	{ kind: 'string', size: 50 },
	{ kind: 'boolean' },
	{ kind: 'int16' },
	{ kind: 'int32' },
	{ kind: 'int16' },
	{ kind: 'int16' },
	{ kind: 'memo' },
	{ kind: 'memo' }
];

const sectionFields: TestField[] = [
	{ kind: 'string', size: 30 },
	{ kind: 'string', size: 31 },
	{ kind: 'string', size: 30 },
	{ kind: 'memo' },
	{ kind: 'memo' },
	{ kind: 'int32' },
	{ kind: 'int32' }
];

describe('parseMangoDrumFile', () => {
	it('imports Mango metadata, patterns, merged cells, instruments and volume', async () => {
		const file = await parseMangoDrumFile(buildSyntheticMangoFile(), 'fallback.grid');

		expect(file.name).toBe('Synthetic Mango');
		expect(file.grids.size).toBe(1);
		expect(file.instruments.size).toBe(1);

		const instrument = [...file.instruments.values()][0];
		expect(instrument.name).toBe('Timba');
		expect([...instrument.hitTypes.values()].map((hit) => hit.key)).toEqual(['O']);
		expect(file.instrumentVolumes?.[instrument.id]).toBeCloseTo(Math.pow(10, -600 / 2000));

		const grid = [...file.grids.values()][0];
		expect(grid.config).toMatchObject({
			name: 'Intro',
			bpm: 96,
			bars: 1,
			beatsPerBar: 4,
			beatDivisions: 4
		});
		expect(grid.gridCols).toBe(16);
		expect(grid.rows[0].cells[0].cells_occupied).toBe(2);
		expect(grid.rows[0].cells[1]).toEqual({ cells_occupied: 0, hits: [] });
		expect(grid.rows[0].cells[0].hits).toHaveLength(3);
		expect(grid.rows[0].cells[0].hits.map((hit) => hit.hitId)).toEqual([
			instrument.hitTypes.values().next().value?.id,
			instrument.hitTypes.values().next().value?.id,
			instrument.hitTypes.values().next().value?.id
		]);
		expect(hitKeyAt(grid.rows[0].cells[0], instrument)).toBe('O');
		expect(hitKeyAt(grid.rows[0].cells[2], instrument)).toBe('O');
	});

	it('rejects files without the Absolute Database signature', async () => {
		await expect(parseMangoDrumFile(new ArrayBuffer(128))).rejects.toThrow(
			/Not a Mango Drum Absolute Database file/
		);
	});
});

function hitKeyAt(
	cell: { hits: { hitId: string }[] },
	instrument: { hitTypes: Map<string, { key: string }> }
) {
	return instrument.hitTypes.get(cell.hits[0]?.hitId)?.key;
}

function buildSyntheticMangoFile(): ArrayBuffer {
	const bytes = new Uint8Array(PAGE_COUNT * PAGE_SIZE + PAGE_HEADER_OFFSET);
	const view = new DataView(bytes.buffer);
	bytes.set(new TextEncoder().encode('ABS0LUTEDATABASE'), 0);
	view.setInt16(16, 76, true);
	view.setFloat64(18, 5.03, true);
	view.setUint16(26, PAGE_SIZE, true);
	view.setUint16(28, 8, true);
	view.setInt32(30, PAGE_COUNT, true);
	view.setInt32(34, PAGE_COUNT - 1, true);
	view.setUint8(43, 0);

	writeCatalog(bytes, [
		{ name: 'Config', id: 1 },
		{ name: 'Sections', id: 2 },
		{ name: 'Section1', id: 3 }
	]);
	writeDataPage(bytes, 2, 1, configFields, [
		null,
		'Synthetic Mango',
		'Test',
		null,
		3,
		0,
		null,
		false
	]);
	writeDataPage(bytes, 3, 2, sectionsFields, [1, 'Intro', true, 1, 96, 4, 4, null, null]);

	const pattern =
		['2OOO', '0', 'O', '', '', '', '', '', '', '', '', '', '', '', '', ''].join('|') + '|';
	const hands = Array.from({ length: 16 }, () => '').join('|') + '|';
	writeBlobPage(bytes, 4, [pattern, hands]);
	writeDataPage(bytes, 5, 3, sectionFields, [
		'Timba',
		null,
		null,
		{ page: 4, item: 0 } satisfies TestMemo,
		{ page: 4, item: 1 } satisfies TestMemo,
		-600,
		0
	]);

	return bytes.buffer;
}

function writeCatalog(bytes: Uint8Array, tables: { name: string; id: number }[]) {
	const raw = new Uint8Array(tables.length * 272);
	const rawView = new DataView(raw.buffer);
	tables.forEach((table, index) => {
		const offset = index * 272;
		const name = new TextEncoder().encode(table.name);
		raw[offset] = name.length;
		raw.set(name, offset + 1);
		rawView.setInt32(offset + 256, table.id, true);
	});

	const payload = pageData(bytes, 1);
	payload[0] = 10;
	const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
	view.setUint32(1, raw.length, true);
	view.setUint32(5, raw.length, true);
	payload[9] = 0;
	payload.set(raw, 10);
	writePageHeader(bytes, 1, 6, -1);
}

function writeDataPage(
	bytes: Uint8Array,
	page: number,
	objectId: number,
	fields: TestField[],
	values: unknown[]
) {
	const sizes = fields.map(testFieldSize);
	const nullFlagBytes = Math.ceil(fields.length / 8);
	const recordSize = nullFlagBytes + sizes.reduce((sum, size) => sum + size, 0);
	let recordsPerPage = Math.floor((PAGE_SIZE - 40) / recordSize);
	while (
		recordsPerPage > 0 &&
		Math.ceil(recordsPerPage / 8) + recordsPerPage * recordSize > PAGE_SIZE - 40
	) {
		recordsPerPage--;
	}
	const bitmapBytes = Math.ceil(recordsPerPage / 8);
	const payload = pageData(bytes, page);
	payload[0] = 1;
	let offset = bitmapBytes;
	const nullFlags = payload.subarray(offset, offset + nullFlagBytes);
	offset += nullFlagBytes;

	fields.forEach((field, index) => {
		const size = sizes[index];
		const value = values[index];
		if (value === null || value === undefined) {
			nullFlags[Math.floor(index / 8)] |= 1 << index % 8;
		} else {
			writeTestValue(payload.subarray(offset, offset + size), field, value);
		}
		offset += size;
	});
	writePageHeader(bytes, page, 10, objectId);
}

function writeBlobPage(bytes: Uint8Array, page: number, values: string[]) {
	const payload = pageData(bytes, page);
	const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
	const encoded = values.map((value) => new TextEncoder().encode(value));
	view.setBigUint64(0, BigInt(encoded.length), true);
	view.setBigUint64(8, BigInt(encoded[0].length), true);
	view.setBigUint64(16, BigInt(encoded[0].length), true);
	let offset = 24;
	payload.set(encoded[0], offset);
	offset += encoded[0].length;

	for (let index = 1; index < encoded.length; index++) {
		view.setUint16(offset, index, true);
		view.setUint32(offset + 2, 0, true);
		view.setBigUint64(offset + 6, BigInt(encoded[index].length), true);
		view.setBigUint64(offset + 14, BigInt(encoded[index].length), true);
		offset += 22;
		payload.set(encoded[index], offset);
		offset += encoded[index].length;
	}
	writePageHeader(bytes, page, 11, -1);
}

function writePageHeader(bytes: Uint8Array, page: number, type: number, objectId: number) {
	const offset = page * PAGE_SIZE + PAGE_HEADER_OFFSET;
	bytes.set(new TextEncoder().encode('ABSP'), offset);
	const view = new DataView(bytes.buffer);
	view.setInt32(offset + 4, 1, true);
	view.setUint16(offset + 8, type, true);
	view.setInt32(offset + 10, -1, true);
	view.setInt32(offset + 22, objectId, true);
}

function pageData(bytes: Uint8Array, page: number) {
	const start = page * PAGE_SIZE + PAGE_DATA_OFFSET;
	return bytes.subarray(start, start + PAGE_SIZE - 40);
}

function testFieldSize(field: TestField) {
	switch (field.kind) {
		case 'string':
			return field.size + 1;
		case 'int16':
		case 'boolean':
			return 2;
		case 'int32':
			return 4;
		case 'memo':
			return 6;
	}
}

function writeTestValue(target: Uint8Array, field: TestField, value: unknown) {
	const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
	switch (field.kind) {
		case 'string':
			target.set(new TextEncoder().encode(String(value)).subarray(0, target.length - 1));
			break;
		case 'int16':
			view.setInt16(0, Number(value), true);
			break;
		case 'int32':
			view.setInt32(0, Number(value), true);
			break;
		case 'boolean':
			view.setUint16(0, value ? 1 : 0, true);
			break;
		case 'memo': {
			const memo = value as TestMemo;
			view.setInt32(0, memo.page, true);
			view.setUint16(4, memo.item, true);
			break;
		}
	}
}
