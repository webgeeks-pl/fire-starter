import type { Context } from '../context.ts';
import { argv } from '../package-manager.ts';
import { appDir, type FrontendApp } from '../model.ts';
import { node } from '../versions.ts';

/** The Products example needs an API with a database to talk to; without one, frontends start clean. */
export function hasExample(ctx: Context): boolean {
	return ctx.answers.content === 'example' && ctx.contract && ctx.hasDatabase;
}

/** The sign-in fields of AppConfig, the type of /config.json in single-page apps. */
export function authConfigType(ctx: Context): string {
	return {
		none: '',
		oidc: '\n\tauth: { authority: string; clientId: string };',
		supabase: '\n\tsupabase: { url: string; publishableKey: string };',
	}[ctx.auth];
}

/** The browser sign-in library for single-page apps (Angular, React). */
export function authDependencies(ctx: Context): Record<string, string> {
	if (ctx.auth === 'oidc') {
		return { 'oidc-client-ts': node.oidcClientTs };
	}
	if (ctx.auth === 'supabase') {
		return { '@supabase/supabase-js': node.supabaseJs };
	}
	return {};
}

/** The package.json script that runs the dev server. In Next.js, `start` means the production server. */
export function devScript(app: FrontendApp): string {
	return app.framework === 'next' || app.framework === 'astro' ? 'dev' : 'start';
}

/** Single-page apps read settings from /config.json at runtime; Next.js and Astro read environment variables. */
export function usesConfigJson(app: FrontendApp): boolean {
	return app.framework === 'angular' || app.framework === 'react';
}

/** Lets `shadcn add` drop new components where the existing ones are. */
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

function e2eSpec(ctx: Context): string {
	if (!hasExample(ctx)) {
		return `import { expect, test } from '@playwright/test';

test('the app starts', async ({ page }) => {
	await page.goto('/');

	await expect(page.getByRole('heading', { name: 'It works.' })).toBeVisible();
});
`;
	}
	if (ctx.auth === 'supabase') {
		// No Supabase project in CI, so these check what works signed out.
		return `import { expect, test } from '@playwright/test';

test('anyone can see the products', async ({ page }) => {
	await page.goto('/products');

	await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();
});

test('adding a product asks to sign in first', async ({ page }) => {
	await page.goto('/products/new');

	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
`;
	}
	const signIn =
		ctx.auth === 'oidc'
			? `
	// Keycloak's sign-in page, with a test user from keycloak/realm.json.
	await page.getByLabel('Username or email').fill('alice');
	await page.getByLabel('Password', { exact: true }).fill('alice');
	await page.getByRole('button', { name: 'Sign In' }).click();
	// Back on the form; waiting for it to load means typing isn't lost to hydration.
	await page.waitForURL(/\\/products\\/new$/);
`
			: '';
	return `import { expect, test } from '@playwright/test';

test('${ctx.auth === 'oidc' ? 'sign in, create' : 'create'} a product and see it in the list', async ({ page }) => {
	const name = \`Mug \${Date.now()}\`;

	await page.goto('/products/new');${signIn}
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Price').fill('12.50');
	await page.getByRole('button', { name: 'Save' }).click();

	await expect(page).toHaveURL(/\\/products$/);
	await expect(page.getByRole('link', { name })).toBeVisible();
});
`;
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
			command: 'dotnet run --project ../../${ctx.csharp.projectDir(backend)} --launch-profile http',
			url: 'http://localhost:${ctx.ports.get(backend.name)}/health',
			reuseExistingServer: !process.env['CI'],
			timeout: 120_000,
		},`,
		`		{
			command: '${ctx.pm.runHere(devScript(app))}',
			url: 'http://localhost:${port}',
			reuseExistingServer: !process.env['CI'],
			timeout: 120_000,
		},`,
	].filter(Boolean);

	project.addFile(
		`${appDir(app)}/playwright.config.ts`,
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

	const spec = options.spec ?? e2eSpec(ctx);
	project.addFile(`${appDir(app)}/e2e/app.spec.ts`, spec);
	project.extendRecipe({
		group: 'check',
		name: 'test-e2e',
		doc: 'Run the Playwright end-to-end tests (starts what it needs)',
		lines: [ctx.pm.run(app, 'e2e')],
	});
	project.addCommand({
		label: 'Installing the Playwright browser',
		...argv(ctx.pm.exec('playwright install chromium')),
		cwd: appDir(app),
		optional: true,
	});
}
