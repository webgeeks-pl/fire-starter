import type { Context } from '../context.ts';
import type { AngularApp } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { node } from '../versions.ts';

export function angular(ctx: Context): void {
	for (const app of ctx.frontends) {
		addApp(ctx, app);
	}
}

function hasExample(ctx: Context): boolean {
	return ctx.answers.content === 'example' && ctx.contract && ctx.hasDatabase;
}

function addApp(ctx: Context, app: AngularApp): void {
	const { project } = ctx;
	const dir = app.name;
	const styleExt = app.options.styling === 'scss' ? 'scss' : 'css';
	const vars = {
		...ctx.vars,
		appTitle: toPascalCase(ctx.answers.name),
		contractPackage: `@${ctx.answers.name}/api-client`,
	};

	project.copyTemplate(ctx.template('angular/base'), dir, vars);
	if (ctx.contract) {
		project.copyTemplate(ctx.template('angular/contract'), dir, vars);
	}
	if (hasExample(ctx)) {
		project.copyTemplate(ctx.template('angular/example'), dir, vars);
	}

	project.addFile(`${dir}/src/styles.${styleExt}`, globalStyles(app));
	if (app.options.styling === 'tailwind') {
		project.mergeJson(`${dir}/.postcssrc.json`, { plugins: { '@tailwindcss/postcss': {} } });
	}
	project.addFile(`${dir}/src/app/app.ts`, appComponent(ctx, app));
	project.addFile(`${dir}/src/app/app.routes.ts`, routes(ctx));
	if (!hasExample(ctx)) {
		project.addFile(`${dir}/src/app/features/home/home.ts`, homeComponent());
	}

	project.mergeJson(`${dir}/package.json`, packageJson(ctx, app));
	project.mergeJson(`${dir}/angular.json`, angularJson(ctx, app, styleExt));
	if (ctx.backends.length > 0) {
		const backend = ctx.backends[0]!;
		project.mergeJson(`${dir}/proxy.conf.json`, {
			'/api': { target: `http://localhost:${ctx.ports.get(backend.name)}`, secure: false },
		});
	}

	// Lists the keys config.json needs: geek warns when one is missing from secrets, and CI copies it as is.
	project.mergeJson(`${dir}/public/config.example.json`, { environment: 'development' });

	if (ctx.answers.extras.tests) {
		addE2e(ctx, app);
	}

	project.addRecipe({
		group: 'run',
		name: app.name,
		params: '*args',
		doc: `Run only ${app.name}; pass --open to open a browser`,
		lines: [`pnpm --filter ${app.name} start {{ args }}`],
	});
	project.addRecipe({
		group: 'tools',
		name: 'ng',
		params: '*args',
		doc: 'Run any Angular CLI command, e.g. just ng generate component products/list',
		workingDirectory: dir,
		lines: ['pnpm exec ng {{ args }}'],
	});
	project.addCheck('build', `pnpm --filter ${app.name} build`);
	project.addCheck('lint', `pnpm --filter ${app.name} lint`);
	if (ctx.answers.extras.tests) {
		project.addCheck('test', `pnpm --filter ${app.name} test`);
	}
}

function globalStyles(app: AngularApp): string {
	if (app.options.styling === 'tailwind') {
		return "@import 'tailwindcss';\n";
	}
	return `*,
*::before,
*::after {
	box-sizing: border-box;
}

body {
	margin: 0;
	font-family: system-ui, sans-serif;
	line-height: 1.5;
}
`;
}

function appComponent(ctx: Context, app: AngularApp): string {
	const title = toPascalCase(ctx.answers.name);
	const nav = hasExample(ctx) ? '\n\t\t\t\t<a routerLink="/products">Products</a>' : '';
	const tailwind = app.options.styling === 'tailwind';
	const headerClass = tailwind
		? 'flex items-center gap-6 border-b border-neutral-200 px-6 py-4'
		: 'header';
	const mainClass = tailwind ? 'mx-auto max-w-4xl p-6' : 'main';
	const styles = tailwind
		? ''
		: `
	styles: \`
		.header { display: flex; align-items: center; gap: 1.5rem; padding: 1rem 1.5rem; border-bottom: 1px solid #e5e5e5; }
		.main { max-width: 56rem; margin: 0 auto; padding: 1.5rem; }
	\`,`;
	return `import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

@Component({
	selector: 'app-root',
	imports: [RouterLink, RouterOutlet],
	template: \`
		<header class="${headerClass}">
			<a routerLink="/"><strong>${title}</strong></a>
			<nav>${nav}
			</nav>
		</header>
		<main class="${mainClass}">
			<router-outlet />
		</main>
	\`,${styles}
})
export class App {}
`;
}

function routes(ctx: Context): string {
	if (hasExample(ctx)) {
		return `import type { Routes } from '@angular/router';

export const routes: Routes = [
	{ path: '', pathMatch: 'full', redirectTo: 'products' },
	{
		path: 'products',
		loadComponent: () => import('./features/products/products').then((m) => m.Products),
	},
	{
		path: 'products/new',
		loadComponent: () => import('./features/products/product-form').then((m) => m.ProductForm),
	},
	{
		path: 'products/:id',
		loadComponent: () => import('./features/products/product-form').then((m) => m.ProductForm),
	},
];
`;
	}
	return `import type { Routes } from '@angular/router';

export const routes: Routes = [
	{ path: '', loadComponent: () => import('./features/home/home').then((m) => m.Home) },
];
`;
}

function homeComponent(): string {
	return `import { Component } from '@angular/core';

@Component({
	selector: 'app-home',
	template: \`
		<h1>It works.</h1>
		<p>Add your first feature under <code>src/app/features/</code>.</p>
	\`,
})
export class Home {}
`;
}

function packageJson(ctx: Context, app: AngularApp): Record<string, unknown> {
	const devDependencies: Record<string, string> = {
		'@angular-eslint/builder': node.angularEslint,
		'@angular/build': node.angularCli,
		'@angular/cli': node.angularCli,
		'@angular/compiler-cli': node.angular,
		'@eslint/js': node.eslintJs,
		'angular-eslint': node.angularEslint,
		eslint: node.eslint,
		jsdom: node.jsdom,
		typescript: node.typescript,
		'typescript-eslint': node.typescriptEslint,
		vitest: node.vitest,
	};
	if (app.options.styling === 'tailwind') {
		devDependencies['@tailwindcss/postcss'] = node.tailwind;
		devDependencies['postcss'] = node.postcss;
		devDependencies['tailwindcss'] = node.tailwind;
	}
	if (app.options.styling === 'scss') {
		devDependencies['sass'] = node.sass;
	}
	if (ctx.answers.extras.tests) {
		devDependencies['@playwright/test'] = node.playwright;
	}

	const dependencies: Record<string, string> = {
		'@angular/common': node.angular,
		'@angular/compiler': node.angular,
		'@angular/core': node.angular,
		'@angular/forms': node.angular,
		'@angular/platform-browser': node.angular,
		'@angular/router': node.angular,
		rxjs: node.rxjs,
		tslib: node.tslib,
	};
	if (ctx.contract) {
		dependencies[`@${ctx.answers.name}/api-client`] = 'workspace:*';
	}

	const scripts: Record<string, string> = {
		ng: 'ng',
		start: 'ng serve',
		build: 'ng build',
		test: 'ng test --watch=false',
		lint: 'ng lint',
	};
	if (ctx.answers.extras.tests) {
		scripts['e2e'] = 'playwright test';
	}

	return {
		name: app.name,
		version: '0.0.0',
		private: true,
		scripts,
		dependencies: sortKeys(dependencies),
		devDependencies: sortKeys(devDependencies),
	};
}

function angularJson(ctx: Context, app: AngularApp, styleExt: string): Record<string, unknown> {
	const serveOptions: Record<string, unknown> = {
		port: ctx.ports.get(app.name),
	};
	if (ctx.backends.length > 0) {
		serveOptions['proxyConfig'] = 'proxy.conf.json';
	}
	return {
		$schema: './node_modules/@angular/cli/lib/config/schema.json',
		version: 1,
		cli: { packageManager: 'pnpm', analytics: false, schematicCollections: ['angular-eslint'] },
		newProjectRoot: 'projects',
		projects: {
			[app.name]: {
				projectType: 'application',
				schematics: {
					'@schematics/angular:component': { style: styleExt },
				},
				root: '',
				sourceRoot: 'src',
				prefix: 'app',
				architect: {
					build: {
						builder: '@angular/build:application',
						options: {
							browser: 'src/main.ts',
							tsConfig: 'tsconfig.app.json',
							inlineStyleLanguage: styleExt,
							assets: [{ glob: '**/*', input: 'public' }],
							styles: [`src/styles.${styleExt}`],
						},
						configurations: {
							production: {
								budgets: [
									{
										type: 'initial',
										maximumWarning: '500kB',
										maximumError: '1MB',
									},
									{
										type: 'anyComponentStyle',
										maximumWarning: '4kB',
										maximumError: '8kB',
									},
								],
								outputHashing: 'all',
							},
							development: {
								optimization: false,
								extractLicenses: false,
								sourceMap: true,
							},
						},
						defaultConfiguration: 'production',
					},
					serve: {
						builder: '@angular/build:dev-server',
						options: serveOptions,
						configurations: {
							production: { buildTarget: `${app.name}:build:production` },
							development: { buildTarget: `${app.name}:build:development` },
						},
						defaultConfiguration: 'development',
					},
					test: {
						builder: '@angular/build:unit-test',
					},
					lint: {
						builder: '@angular-eslint/builder:lint',
						options: { lintFilePatterns: ['src/**/*.ts', 'src/**/*.html'] },
					},
				},
			},
		},
	};
}

function addE2e(ctx: Context, app: AngularApp): void {
	const { project } = ctx;
	const port = ctx.ports.get(app.name);
	const backend = ctx.backends[0];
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
			command: 'pnpm start',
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

	const spec = hasExample(ctx)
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
`;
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

function sortKeys(record: Record<string, string>): Record<string, string> {
	return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}
