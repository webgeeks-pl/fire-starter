import { describe, expect, it } from 'vitest';
import { toPascalCase, validateAppName, validateProjectName } from '../src/naming.ts';

describe('validateProjectName', () => {
	it.each(['shop', 'my-shop', 'shop2', 'a-b-c'])('accepts %s', (name) => {
		expect(validateProjectName(name)).toBeUndefined();
	});

	it.each(['', 'My-Shop', '2shop', 'my_shop', 'my--shop', 'shop-', 'x'.repeat(51)])(
		'rejects "%s"',
		(name) => {
			expect(validateProjectName(name)).toBeTypeOf('string');
		},
	);
});

describe('validateAppName', () => {
	it('rejects shared folder names and duplicates', () => {
		expect(validateAppName('libs', [])).toMatch(/reserved/);
		expect(validateAppName('web', ['web'])).toMatch(/already/);
		expect(validateAppName('admin', ['web'])).toBeUndefined();
	});
});

it('builds .NET-style names', () => {
	expect(toPascalCase('demo-shop')).toBe('DemoShop');
});
