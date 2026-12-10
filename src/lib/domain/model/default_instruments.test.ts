import { describe, expect, it } from 'vitest';
import { defaultInstruments } from './default_instruments';

describe('defaultInstruments', () => {
	it('includes the Mango Drum cowbell notation with its built-in sample', () => {
		const cowbell = defaultInstruments.find((instrument) => instrument.name === 'Cowbell');

		expect(cowbell?.hitTypes).toEqual([
			expect.objectContaining({
				key: 'B',
				description: 'Bell',
				audioFileName: 'cowbell.mp3'
			})
		]);
	});
});
