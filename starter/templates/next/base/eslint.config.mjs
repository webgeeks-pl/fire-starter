// @ts-check
import eslint from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import { defineConfig, globalIgnores } from 'eslint/config';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
	globalIgnores(['.next/', 'out/', 'next-env.d.ts', 'playwright-report/', 'test-results/']),
	{
		files: ['**/*.{ts,tsx}'],
		extends: [
			eslint.configs.recommended,
			tseslint.configs.recommended,
			tseslint.configs.stylistic,
			reactHooks.configs.flat['recommended-latest'],
			jsxA11y.flatConfigs.recommended,
		],
		plugins: { '@next/next': nextPlugin },
		rules: { ...nextPlugin.configs.recommended.rules, ...nextPlugin.configs['core-web-vitals'].rules },
		languageOptions: { globals: { ...globals.browser, ...globals.node } },
	},
]);
