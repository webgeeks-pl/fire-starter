import { expect, it } from 'vitest';
import { safeReturnTo } from './return-to';

it('keeps paths on this site', () => {
	expect(safeReturnTo('/products/new')).toBe('/products/new');
});

it('refuses other sites', () => {
	expect(safeReturnTo('https://example.com')).toBe('/');
	expect(safeReturnTo('//example.com')).toBe('/');
	expect(safeReturnTo(null)).toBe('/');
});
