import { describe, expect, it } from 'vitest';
import type { Grid, GridCell, InstrumentHit } from '../types/grid_domain';
import { encodeMp3 } from './mp3_encoder';
import { mixSong, trimSample } from './song_mixer';
import { buildSongSchedule } from './song_schedule';

const kick: InstrumentHit = { instrumentId: 'drum', hitId: 'kick' };
const bell: InstrumentHit = { instrumentId: 'agogo', hitId: 'bell' };
const cell = (hits: InstrumentHit[] = [], cells_occupied = 1): GridCell => ({
	hits,
	cells_occupied
});

function makeGrid(index: number, cells: GridCell[], msPerBeatDivision = 100, repetitions = 1) {
	return {
		id: `grid-${index}`,
		index,
		config: { repetitions },
		rows: [{ cells }],
		msPerBeatDivision,
		gridCols: cells.length
	} as unknown as Grid;
}

describe('buildSongSchedule', () => {
	it('plays grids in index order, with their own tempo and repetitions', () => {
		const second = makeGrid(1, [cell([bell]), cell()], 50);
		const first = makeGrid(0, [cell(), cell([kick])], 100, 2);

		expect(buildSongSchedule([second, first], () => true)).toEqual({
			hits: [
				{ hit: kick, timeMs: 100 },
				{ hit: kick, timeMs: 300 },
				{ hit: bell, timeMs: 400 }
			],
			durationMs: 500
		});
	});

	it('spreads hits evenly over merged cells', () => {
		const grid = makeGrid(0, [cell([kick, kick, kick], 3), cell([], 0), cell([], 0)]);
		const times = buildSongSchedule([grid], () => true).hits.map((h) => h.timeMs);
		expect(times).toEqual([0, 100, 200]);
	});

	it('leaves out inaudible hits without shortening the song', () => {
		const grid = makeGrid(0, [cell([kick]), cell([bell])]);
		const schedule = buildSongSchedule([grid], (hit) => hit.instrumentId !== 'drum');
		expect(schedule).toEqual({ hits: [{ hit: bell, timeMs: 100 }], durationMs: 200 });
	});
});

describe('mixSong', () => {
	const mono = (...values: number[]) => [new Float32Array(values)];

	it('overlaps hits, applies volume, and lets the last hit ring out', () => {
		const schedule = {
			hits: [
				{ hit: kick, timeMs: 0 },
				{ hit: bell, timeMs: 1000 }
			],
			durationMs: 2000
		};
		const samples = new Map([
			['kick', mono(0.5, 0.5)],
			['bell', mono(0.5, 0.5, 0.5)]
		]);
		// 1 frame per second
		const mix = mixSong(schedule, samples, (hit) => (hit.instrumentId === 'drum' ? 1 : 0.5), 1);
		expect(mix.map((c) => [...c])).toEqual([[0.5, 0.75, 0.25, 0.25]]);
	});

	it('scales down a mix that would clip, and plays mono samples on both stereo channels', () => {
		const schedule = {
			hits: [
				{ hit: kick, timeMs: 0 },
				{ hit: bell, timeMs: 0 }
			],
			durationMs: 1000
		};
		const samples = new Map([
			['kick', mono(1)],
			['bell', [new Float32Array([1]), new Float32Array([0])]]
		]);
		const mix = mixSong(schedule, samples, () => 1, 1);
		expect(mix.map((c) => [...c])).toEqual([[1], [0.5]]);
	});
});

describe('trimSample', () => {
	const trim = (trimStartSeconds?: number, trimEndSeconds?: number) =>
		trimSample([new Float32Array([1, 2, 3, 4])], { trimStartSeconds, trimEndSeconds }, 1).map(
			(c) => [...c]
		);

	it('keeps only the trimmed range', () => {
		expect(trim()).toEqual([[1, 2, 3, 4]]);
		expect(trim(1, 3)).toEqual([[2, 3]]);
		expect(trim(2)).toEqual([[3, 4]]);
		expect(trim(1, 99)).toEqual([[2, 3, 4]]);
	});
});

describe('encodeMp3', () => {
	it.each([1, 2])('encodes %i channel(s) to an MP3 of the right size', async (channels) => {
		const pcm = Array.from({ length: channels }, () => new Float32Array(44100 * 2).fill(0.1));
		const blob = await encodeMp3(pcm, 44100);
		const bytes = new Uint8Array(await blob.arrayBuffer());

		expect(blob.type).toBe('audio/mpeg');
		expect(bytes[0]).toBe(0xff); // MPEG frame sync
		expect(bytes[1] & 0xe0).toBe(0xe0);
		// 2 seconds at 192kbps is 48kB, plus a little padding
		expect(bytes.length).toBeGreaterThan(47_000);
		expect(bytes.length).toBeLessThan(51_000);
	});
});
