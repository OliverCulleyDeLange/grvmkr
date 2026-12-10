import { describe, expect, it } from 'vitest';
import { nextAvailableHitKey } from './addHitUseCase';

describe('nextAvailableHitKey', () => {
	it('uses the next letter after the previous hit', () => {
		expect(nextAvailableHitKey(['X'])).toBe('Y');
		expect(nextAvailableHitKey(['X', 'Y'])).toBe('Z');
	});

	it('wraps around and skips keys already used by the instrument', () => {
		expect(nextAvailableHitKey(['Y', 'Z', 'A'])).toBe('B');
	});

	it('preserves lower-case keys', () => {
		expect(nextAvailableHitKey(['m'])).toBe('n');
	});
});
