import type { Context } from '../context.ts';
import type { FrontendApp } from '../model.ts';

/** The Products example needs an API with a database to talk to; without one, frontends start clean. */
export function hasExample(ctx: Context): boolean {
	return ctx.answers.content === 'example' && ctx.contract && ctx.hasDatabase;
}

/** The package.json script that runs the dev server. In Next.js, `start` means the production server. */
export function devScript(app: FrontendApp): string {
	return app.framework === 'next' || app.framework === 'astro' ? 'dev' : 'start';
}

/** Single-page apps read settings from /config.json at runtime; Next.js and Astro read environment variables. */
export function usesConfigJson(app: FrontendApp): boolean {
	return app.framework === 'angular' || app.framework === 'react';
}

/** Lets `pnpm dlx shadcn add` drop new components where the existing ones are. */
export function shadcnComponentsJson(rsc: boolean, css: string): Record<string, unknown> {
	return {
		$schema: 'https://ui.shadcn.com/schema.json',
		style: 'new-york',
		rsc,
		tsx: true,
		tailwind: { config: '', css, baseColor: 'neutral', cssVariables: true },
		iconLibrary: 'lucide',
		aliases: {
			components: '@/components',
			utils: '@/lib/utils',
			ui: '@/components/ui',
			lib: '@/lib',
			hooks: '@/hooks',
		},
	};
}

export function sortKeys(record: Record<string, string>): Record<string, string> {
	return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}

/** Astro sites don't talk to the API, so their tests bring their own spec and start no backend. */
export function addE2e(
	ctx: Context,
	app: FrontendApp,
	options: { spec?: string; withApi?: boolean } = {},
): void {
	const { project } = ctx;
	const port = ctx.ports.get(app.name);
	const backend = options.withApi === false ? undefined : ctx.backends[0];
	const servers = [
		backend &&
			`		{
			// Locally the API reads its connection string from User Secrets; in CI from the environment.
			command: 'dotnet run --project ../${ctx.csharp.projectDir(backend)} --launch-profile http',
			url: 'http://localhost:${ctx.ports.get(backend.name)}/health',
			reuseExistingServer: !process.env['CI'],
			timeout: 120_000,
		},`,
		`		{
			command: 'pnpm ${devScript(app)}',
			url: 'http://localhost:${port}',
			reuseExistingServer: !process.env['CI'],
			timeout: 120_000,
		},`,
	].filter(Boolean);

	project.addFile(
		`${app.name}/playwright.config.ts`,
		`import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env['CI'],
	retries: process.env['CI'] ? 1 : 0,
	use: {
		baseURL: 'http://localhost:${port}',
		trace: 'on-first-retry',
	},
	// Chromium only: every extra browser is another download in CI and rarely finds anything new.
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
${servers.join('\n')}
	],
});
`,
	);

	const spec =
		options.spec ??
		(hasExample(ctx)
			? `import { expect, test } from '@playwright/test';

test('create a product and see it in the list', async ({ page }) => {
	const name = \`Mug \${Date.now()}\`;

	await page.goto('/products/new');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Price').fill('12.50');
	await page.getByRole('button', { name: 'Save' }).click();

	await expect(page).toHaveURL(/\\/products$/);
	await expect(page.getByRole('link', { name })).toBeVisible();
});
`
			: `import { expect, test } from '@playwright/test';

test('the app starts', async ({ page }) => {
	await page.goto('/');

	await expect(page.getByRole('heading', { name: 'It works.' })).toBeVisible();
});
`);
	project.addFile(`${app.name}/e2e/app.spec.ts`, spec);
	project.addRecipe({
		group: 'check',
		name: 'test-e2e',
		doc: 'Run the Playwright end-to-end tests (starts what it needs)',
		lines: [`pnpm --filter ${app.name} e2e`],
	});
	project.addCommand({
		label: 'Installing the Playwright browser',
		command: 'pnpm',
		args: ['--filter', app.name, 'exec', 'playwright', 'install', 'chromium'],
		optional: true,
	});
}
