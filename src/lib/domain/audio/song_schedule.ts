import type { Grid, InstrumentHit } from '../types/grid_domain';

export type ScheduledHit = {
	hit: InstrumentHit;
	timeMs: number;
};

export type SongSchedule = {
	hits: ScheduledHit[];
	durationMs: number;
};

// Lays out every hit in the song on a timeline, following the same rules as 'Play File':
// grids in order, each repeated, with the hits in a merged cell spread evenly across it.
export function buildSongSchedule(
	grids: Grid[],
	isAudible: (hit: InstrumentHit) => boolean
): SongSchedule {
	const hits: ScheduledHit[] = [];
	let gridStartMs = 0;

	for (const grid of [...grids].sort((a, b) => a.index - b.index)) {
		const cellMs = grid.msPerBeatDivision;
		const loopMs = grid.gridCols * cellMs;
		const repetitions = Math.max(1, grid.config.repetitions);

		for (let repetition = 0; repetition < repetitions; repetition++) {
			const loopStartMs = gridStartMs + repetition * loopMs;
			for (const row of grid.rows) {
				row.cells.slice(0, grid.gridCols).forEach((cell, column) => {
					if (cell.cells_occupied < 1) return;
					const hitSpacingMs = (cell.cells_occupied * cellMs) / cell.hits.length;
					cell.hits.forEach((hit, i) => {
						if (!isAudible(hit)) return;
						hits.push({ hit, timeMs: loopStartMs + column * cellMs + i * hitSpacingMs });
					});
				});
			}
		}
		gridStartMs += repetitions * loopMs;
	}

	return { hits, durationMs: gridStartMs };
}
