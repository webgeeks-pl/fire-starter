import type { Context } from '../context.ts';
import { appDir, type AngularApp } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { addE2e, authConfigType, authDependencies, hasExample, sortKeys } from './frontend.ts';
import { spaAuthConfig } from '../auth.ts';
import { node } from '../versions.ts';

export function angular(ctx: Context): void {
	for (const app of ctx.frontends) {
		if (app.framework === 'angular') {
			addApp(ctx, app);
		}
	}
}

function addApp(ctx: Context, app: AngularApp): void {
	const { project } = ctx;
	const dir = appDir(app);
	const styleExt = app.options.styling === 'scss' ? 'scss' : 'css';
	const spartan = app.options.uiLibrary === 'spartan';
	const vars = {
		...ctx.vars,
		// Spartan's components live in libs/ui and are imported as @spartan-ng/helm/<name>, like a package.
		tsPaths: spartan
			? `,\n\t\t"paths": {\n${spartanLibraries.map((lib) => `\t\t\t"@spartan-ng/helm/${lib}": ["./libs/ui/${lib}/src/index.ts"]`).join(',\n')}\n\t\t}`
			: '',
		uiInclude: spartan ? ', "libs/ui/**/src/**/*.ts"' : '',
		appTitle: toPascalCase(ctx.answers.name),
		contractPackage: `@${ctx.answers.name}/api-client`,
		authConfigType: authConfigType(ctx),
	};

	project.copyTemplate(ctx.template('angular/base'), dir, vars);
	if (ctx.contract) {
		project.copyTemplate(ctx.template('angular/contract'), dir, vars);
	}
	if (spartan) {
		project.copyTemplate(ctx.template('angular/spartan'), dir, vars);
	}
	if (hasExample(ctx)) {
		project.copyTemplate(ctx.template('angular/example'), dir, vars);
		project.copyTemplate(
			ctx.template(spartan ? 'angular/example-spartan' : 'angular/example-plain'),
			dir,
			vars,
		);
	}
	if (ctx.auth !== 'none') {
		project.copyTemplate(ctx.template(`angular/auth-${ctx.auth}`), dir, vars);
	}
	project.addFile(`${dir}/src/app/app.config.ts`, appConfig(ctx, spartan));

	// Spartan's template brings the stylesheet: Tailwind plus the theme its components are drawn with.
	if (!spartan) {
		project.addFile(`${dir}/src/styles.${styleExt}`, globalStyles(app));
	}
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
	project.mergeJson(`${dir}/public/config.example.json`, {
		environment: 'development',
		...spaAuthConfig(ctx.answers),
	});

	if (ctx.answers.extras.tests) {
		addE2e(ctx, app);
	}

	project.addRecipe({
		group: 'run',
		name: app.name,
		params: '*args',
		doc: `Run only ${app.name}; pass --open to open a browser`,
		lines: [ctx.pm.run(app, 'start', '{{ args }}')],
	});
	project.addRecipe({
		group: 'tools',
		name: project.recipeNameFor('ng', app.name),
		params: '*args',
		doc: `Run any Angular CLI command in ${app.name}, e.g. just ng generate component products/list`,
		workingDirectory: dir,
		lines: [ctx.pm.exec('ng {{ args }}')],
	});
	if (spartan) {
		const first = !project.hasRecipe('spartan');
		project.addRecipe({
			group: 'tools',
			name: project.recipeNameFor('spartan', app.name),
			params: '*args',
			doc: `Add Spartan UI components to ${app.name}, e.g. just spartan dialog`,
			workingDirectory: dir,
			lines: [ctx.pm.exec('ng generate @spartan-ng/cli:ui {{ args }}')],
		});
		// Its generators run on Nx, which leaves a cache behind.
		if (first) {
			project.addLines('.gitignore', ['', '# Nx (Spartan UI generators)', '.nx/']);
		}
	}
	project.addCheck('build', ctx.pm.run(app, 'build'));
	project.addCheck('lint', ctx.pm.run(app, 'lint'));
	if (ctx.answers.extras.tests) {
		project.addCheck('test', ctx.pm.run(app, 'test'));
	}
}

/** The components the example uses, and those they depend on; the CLI adds more. */
const spartanLibraries = ['utils', 'button', 'input', 'label', 'field', 'separator'];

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
		.main { max-width: 56rem; margin: 0 auto; padding: 1.5rem; }${ctx.auth !== 'none' ? '\n\t\t.account { margin-left: auto; display: flex; align-items: center; gap: 0.75rem; }' : ''}
	\`,`;
	const auth = ctx.auth !== 'none';
	const account = auth
		? `
			<div class="${tailwind ? 'ml-auto flex items-center gap-3' : 'account'}">
				@if (auth.user(); as user) {
					<span>{{ user.name }}</span>
					<button type="button" (click)="auth.signOut()">Sign out</button>
				} @else {
					<button type="button" (click)="auth.signIn()">Sign in</button>
				}
			</div>`
		: '';
	return `import { Component${auth ? ', inject' : ''} } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';${auth ? "\nimport { AuthService } from './core/auth';" : ''}

@Component({
	selector: 'app-root',
	imports: [RouterLink, RouterOutlet],
	template: \`
		<header class="${headerClass}">
			<a routerLink="/"><strong>${title}</strong></a>
			<nav>${nav}
			</nav>${account}
		</header>
		<main class="${mainClass}">
			<router-outlet />
		</main>
	\`,${styles}
})
export class App {${auth ? '\n\tprotected readonly auth = inject(AuthService);\n' : ''}}
`;
}

function routes(ctx: Context): string {
	// Changing products needs a signed-in user; listing them doesn't.
	const guard = ctx.auth !== 'none' ? '\n\t\tcanActivate: [signedIn],' : '';
	const signInRoute =
		ctx.auth === 'supabase'
			? `
	{
		path: 'sign-in',
		loadComponent: () => import('./features/sign-in/sign-in').then((m) => m.SignIn),
	},`
			: '';
	if (hasExample(ctx)) {
		return `import type { Routes } from '@angular/router';${ctx.auth !== 'none' ? "\nimport { signedIn } from './core/auth';" : ''}

export const routes: Routes = [
	{ path: '', pathMatch: 'full', redirectTo: 'products' },
	{
		path: 'products',
		loadComponent: () => import('./features/products/products').then((m) => m.Products),
	},
	{
		path: 'products/new',
		loadComponent: () => import('./features/products/product-form').then((m) => m.ProductForm),${guard}
	},
	{
		path: 'products/:id',
		loadComponent: () => import('./features/products/product-form').then((m) => m.ProductForm),${guard}
	},${signInRoute}
];
`;
	}
	return `import type { Routes } from '@angular/router';

export const routes: Routes = [
	{ path: '', loadComponent: () => import('./features/home/home').then((m) => m.Home) },${signInRoute}
];
`;
}

function appConfig(ctx: Context, spartan: boolean): string {
	const auth = ctx.auth !== 'none';
	const initializer = auth
		? `
		// Config first: sign-in settings come from it. Auth before the router starts, so a return from sign-in
		// is handled before any page loads.
		provideAppInitializer(async () => {
			// inject() only works before the first await.
			const config = inject(AppConfigService);
			const auth = inject(AuthService);
			await config.load();
			await auth.init();
		}),`
		: '\n\t\tprovideAppInitializer(() => inject(AppConfigService).load()),';
	return `import {
	type ApplicationConfig,
	inject,
	provideAppInitializer,
	provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch${auth ? ', withInterceptors' : ''} } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';${spartan ? "\nimport { provideSpartanHlm } from '@spartan-ng/helm/utils';" : ''}
import { routes } from './app.routes';
import { AppConfigService } from './core/app-config';${auth ? "\nimport { authInterceptor, AuthService } from './core/auth';" : ''}

export const appConfig: ApplicationConfig = {
	providers: [${initializer}
		provideBrowserGlobalErrorListeners(),
		provideHttpClient(withFetch()${auth ? ', withInterceptors([authInterceptor])' : ''}),
		provideRouter(routes, withComponentInputBinding()),${spartan ? '\n\t\t// Keeps dialogs and popovers from Spartan above fixed elements, as its docs advise.\n\t\tprovideSpartanHlm(),' : ''}
	],
};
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
	if (app.options.uiLibrary === 'spartan') {
		// Its generators add more components: just spartan button.
		devDependencies['@spartan-ng/cli'] = node.spartanCli;
		devDependencies['tw-animate-css'] = node.twAnimateCss;
	}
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
		...authDependencies(ctx),
		tslib: node.tslib,
		...(app.options.uiLibrary === 'spartan'
			? {
					'@angular/cdk': node.angular,
					'@spartan-ng/brain': node.spartanBrain,
					'class-variance-authority': node.cva,
					cn: node.cn,
				}
			: {}),
	};
	if (ctx.contract) {
		dependencies[`@${ctx.answers.name}/api-client`] = ctx.pm.workspaceDependency;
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
		cli: {
			packageManager: ctx.pm.name,
			analytics: false,
			schematicCollections: ['angular-eslint'],
		},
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
