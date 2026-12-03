// @ts-check
import eslint from '@eslint/js';
import astro from 'eslint-plugin-astro';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
	globalIgnores(['dist/', '.astro/', 'playwright-report/', 'test-results/']),
	eslint.configs.recommended,
	tseslint.configs.recommended,
	tseslint.configs.stylistic,
	astro.configs.recommended,
	astro.configs['jsx-a11y-recommended'],
	// Config files run in Node, not the browser.
	{ files: ['*.config.{mjs,ts}'], languageOptions: { globals: globals.node } },
]);
