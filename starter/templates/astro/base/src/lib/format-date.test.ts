import { expect, it } from 'vitest';
import { formatDate } from './format-date';

it('formats dates in UTC', () => {
	expect(formatDate(new Date('2026-03-01T23:30:00Z'))).toBe('1 March 2026');
});
