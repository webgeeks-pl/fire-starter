import type { Context } from '../context.ts';
import { appDir, type ReactApp } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { spaAuthConfig } from '../auth.ts';
import { node } from '../versions.ts';
import {
	addE2e,
	authConfigType,
	authDependencies,
	hasExample,
	shadcnComponentsJson,
	sortKeys,
} from './frontend.ts';

export function react(ctx: Context): void {
	for (const app of ctx.frontends) {
		if (app.framework === 'react') {
			addApp(ctx, app);
		}
	}
}

function addApp(ctx: Context, app: ReactApp): void {
	const { project } = ctx;
	const dir = appDir(app);
	const shadcn = app.options.uiLibrary === 'shadcn';
	const example = hasExample(ctx);
	const auth = ctx.auth !== 'none';
	const vars = {
		...ctx.vars,
		appTitle: toPascalCase(ctx.answers.name),
		contractPackage: `@${ctx.answers.name}/api-client`,
		authConfigType: authConfigType(ctx),
		authImport: auth ? "\nimport { accessToken } from './auth';" : '',
		apiAuth: auth
			? `

// Sends the access token with every call; the client only ever talks to our API.
api.use({
	onRequest({ request }) {
		const token = accessToken();
		if (token) {
			request.headers.set('Authorization', \`Bearer \${token}\`);
		}
		return request;
	},
});`
			: '',
	};
	if (auth) {
		project.copyTemplate(ctx.template(`react/auth-${ctx.auth}`), dir, vars);
	}

	project.copyTemplate(ctx.template('react/base'), dir, vars);
	if (shadcn) {
		project.copyTemplate(ctx.template('react/shadcn'), dir, vars);
		project.mergeJson(`${dir}/components.json`, shadcnComponentsJson(false, 'src/styles.css'));
	}
	if (ctx.contract) {
		project.copyTemplate(ctx.template('react/contract'), dir, vars);
	}
	if (example) {
		project.copyTemplate(ctx.template('react/example-common'), dir, vars);
		project.copyTemplate(
			ctx.template(shadcn ? 'react/example-shadcn' : 'react/example-plain'),
			dir,
			vars,
		);
	}

	project.addFile(`${dir}/src/styles.css`, globalStyles(app, auth));
	project.addFile(`${dir}/src/main.tsx`, main(ctx));
	project.addFile(`${dir}/src/app/app.tsx`, appComponent(ctx, app));
	project.addFile(`${dir}/src/app/app.test.tsx`, appTest(ctx));
	project.addFile(`${dir}/vite.config.ts`, viteConfig(ctx, app));
	project.mergeJson(`${dir}/package.json`, packageJson(ctx, app));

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
	if (shadcn) {
		project.addRecipe({
			group: 'tools',
			name: project.recipeNameFor('shadcn', app.name),
			params: '*args',
			doc: `Add shadcn/ui components to ${app.name}, e.g. just shadcn add dialog`,
			workingDirectory: dir,
			lines: [ctx.pm.dlx('shadcn@latest {{ args }}')],
		});
	}
	project.addCheck('build', ctx.pm.run(app, 'build'));
	project.addCheck('lint', ctx.pm.run(app, 'lint'));
	if (ctx.answers.extras.tests) {
		project.addCheck('test', ctx.pm.run(app, 'test'));
	}
}

export function globalStyles(app: { options: ReactApp['options'] }, auth = false): string {
	if (app.options.uiLibrary === 'shadcn') {
		return shadcnTheme;
	}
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

.header {
	display: flex;
	align-items: center;
	gap: 1.5rem;
	padding: 1rem 1.5rem;
	border-bottom: 1px solid #e5e5e5;
}

.main {
	max-width: 56rem;
	margin: 0 auto;
	padding: 1.5rem;
}
${
	auth
		? `
.account {
	margin-left: auto;
	display: flex;
	align-items: center;
	gap: 0.75rem;
}
`
		: ''
}`;
}

function main(ctx: Context): string {
	const auth = ctx.auth !== 'none';
	const authImport = auth ? "\nimport { initAuth } from './app/auth';" : '';
	// Config first: sign-in settings come from it. Auth before rendering, so a return from sign-in is handled first.
	const authInit = auth ? '\nawait initAuth();' : '';
	// The router starts as soon as app.tsx loads, so with sign-in it loads only once auth is ready.
	const appImport = auth ? '' : "import { App } from './app/app';\n";
	const appLoad = auth ? "\nconst { App } = await import('./app/app');" : '';
	if (!ctx.contract) {
		return `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
${appImport}import { loadConfig } from './app/config';${authImport}
import './styles.css';

await loadConfig();${authInit}${appLoad}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
`;
	}
	return `import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
${appImport}import { loadConfig } from './app/config';${authImport}
import './styles.css';

// Caches API responses and refetches them when they go stale, so pages don't each manage loading state by hand.
const queryClient = new QueryClient();

await loadConfig();${authInit}${appLoad}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<App />
		</QueryClientProvider>
	</StrictMode>,
);
`;
}

function appComponent(ctx: Context, app: ReactApp): string {
	const title = toPascalCase(ctx.answers.name);
	const example = hasExample(ctx);
	const tailwind = app.options.styling === 'tailwind';
	const headerClass = tailwind
		? 'flex items-center gap-6 border-b border-neutral-200 px-6 py-4'
		: 'header';
	const mainClass = tailwind ? 'mx-auto max-w-4xl p-6' : 'main';
	// Changing products needs a signed-in user; listing them doesn't.
	const guard = ctx.auth !== 'none' ? 'loader: requireSignIn, ' : '';
	const signInRoute =
		ctx.auth === 'supabase'
			? "\n\t\t\t{ path: 'sign-in', lazy: async () => ({ Component: (await import('./features/sign-in/sign-in-page')).SignInPage }) },"
			: '';
	const routes = example
		? `			{ index: true, element: <Navigate to="/products" replace /> },
			{ path: 'products', lazy: async () => ({ Component: (await import('./features/products/products-page')).ProductsPage }) },
			{ path: 'products/new', ${guard}lazy: productForm },
			{ path: 'products/:id', ${guard}lazy: productForm },${signInRoute}`
		: `			{ index: true, element: <HomePage /> },${signInRoute}`;
	const imports = example
		? "import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider } from 'react-router';\n"
		: "import { createBrowserRouter, Link, Outlet, RouterProvider } from 'react-router';\nimport { HomePage } from './features/home/home-page';\n";
	const lazyForm = example
		? `
// Pages load on first visit, so the first screen doesn't wait for code it doesn't show.
const productForm = async () => ({
	Component: (await import('./features/products/product-form-page')).ProductFormPage,
});
`
		: '';
	const account = accountMenu(ctx, tailwind);
	return `${imports}${authImports(ctx)}
function Layout() {${account.hook}
	return (
		<>
			<header className="${headerClass}">
				<Link to="/">
					<strong>${title}</strong>
				</Link>
				<nav>${example ? '\n\t\t\t\t\t<Link to="/products">Products</Link>\n\t\t\t\t' : ''}</nav>${account.markup}
			</header>
			<main className="${mainClass}">
				<Outlet />
			</main>
		</>
	);
}
${lazyForm}
const router = createBrowserRouter([
	{
		element: <Layout />,${example ? "\n\t\t// Shown while the first page's code loads.\n\t\thydrateFallbackElement: <p>Loading…</p>," : ''}
		children: [
${routes}
		],
	},
]);

export function App() {
	return <RouterProvider router={router} />;
}
`;
}

function authImports(ctx: Context): string {
	if (ctx.auth === 'oidc') {
		return "import { requireSignIn, signIn, signOut, useUser } from './auth';\n";
	}
	if (ctx.auth === 'supabase') {
		return "import { requireSignIn, signOut, useUser } from './auth';\n";
	}
	return '';
}

function accountMenu(ctx: Context, tailwind: boolean): { hook: string; markup: string } {
	if (ctx.auth === 'none') {
		return { hook: '', markup: '' };
	}
	const signInControl =
		ctx.auth === 'oidc'
			? `<button type="button" onClick={() => void signIn()}>
							Sign in
						</button>`
			: '<Link to="/sign-in">Sign in</Link>';
	return {
		hook: '\n\tconst user = useUser();',
		markup: `
				<div className="${tailwind ? 'ml-auto flex items-center gap-3' : 'account'}">
					{user ? (
						<>
							<span>{user.name}</span>
							<button type="button" onClick={() => void signOut()}>
								Sign out
							</button>
						</>
					) : (
						${signInControl}
					)}
				</div>`,
	};
}

function appTest(ctx: Context): string {
	if (hasExample(ctx)) {
		return `import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { validationErrors } from './validation-errors';

describe('validationErrors', () => {
	it('returns field errors from a 400', () => {
		const error = new ApiError(400, { errors: { name: ['Enter a name.'] } });

		expect(validationErrors(error)).toEqual({ name: ['Enter a name.'] });
	});

	it('rethrows anything else', () => {
		const error = new ApiError(500, {});

		expect(() => validationErrors(error)).toThrow(error);
	});
});
`;
	}
	return `import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HomePage } from './features/home/home-page';

it('shows the home page', () => {
	render(<HomePage />);

	expect(screen.getByRole('heading', { name: 'It works.' })).toBeInTheDocument();
});
`;
}

function viteConfig(ctx: Context, app: ReactApp): string {
	const tailwind = app.options.styling === 'tailwind';
	const port = ctx.ports.get(app.name);
	const backend = ctx.backends[0];
	const proxy = backend
		? `\n\t\t// Same origin as the API in development, as in production behind one domain: no CORS needed.\n\t\tproxy: { '/api': 'http://localhost:${ctx.ports.get(backend.name)}' },`
		: '';
	return `${tailwind ? "import tailwindcss from '@tailwindcss/vite';\n" : ''}import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [react()${tailwind ? ', tailwindcss()' : ''}],
	resolve: { alias: { '@': '/src' } },
	server: {
		port: ${port},
		strictPort: true,${proxy}
	},
	preview: { port: ${port}, strictPort: true },
	test: {
		environment: 'jsdom',
		setupFiles: ['src/test-setup.ts'],
		include: ['src/**/*.test.{ts,tsx}'],
	},
});
`;
}

function packageJson(ctx: Context, app: ReactApp): Record<string, unknown> {
	const dependencies: Record<string, string> = {
		react: node.react,
		'react-dom': node.react,
		'react-router': node.reactRouter,
		...authDependencies(ctx),
	};
	if (ctx.contract) {
		dependencies[`@${ctx.answers.name}/api-client`] = ctx.pm.workspaceDependency;
		dependencies['@tanstack/react-query'] = node.tanstackQuery;
		dependencies['openapi-fetch'] = node.openapiFetch;
	}
	const devDependencies: Record<string, string> = {
		'@eslint/js': node.eslintJs,
		'@testing-library/dom': node.testingLibraryDom,
		'@testing-library/jest-dom': node.testingLibraryJestDom,
		'@testing-library/react': node.testingLibraryReact,
		'@types/react': node.reactTypes,
		'@types/react-dom': node.reactDomTypes,
		'@vitejs/plugin-react': node.vitePluginReact,
		eslint: node.eslint,
		'eslint-plugin-jsx-a11y': node.eslintJsxA11y,
		'eslint-plugin-react-hooks': node.eslintReactHooks,
		'eslint-plugin-react-refresh': node.eslintReactRefresh,
		globals: node.globals,
		jsdom: node.jsdom,
		typescript: node.typescript,
		'typescript-eslint': node.typescriptEslint,
		vite: node.vite,
		vitest: node.vitest,
	};
	if (app.options.styling === 'tailwind') {
		devDependencies['@tailwindcss/vite'] = node.tailwindVite;
		devDependencies['tailwindcss'] = node.tailwind;
	}
	if (app.options.uiLibrary === 'shadcn') {
		dependencies['class-variance-authority'] = node.cva;
		dependencies['clsx'] = node.clsx;
		dependencies['lucide-react'] = node.lucideReact;
		dependencies['radix-ui'] = node.radixUi;
		dependencies['tailwind-merge'] = node.tailwindMerge;
		devDependencies['tw-animate-css'] = node.twAnimateCss;
	}
	if (ctx.answers.extras.tests) {
		devDependencies['@playwright/test'] = node.playwright;
	}

	const scripts: Record<string, string> = {
		start: 'vite',
		build: 'tsc && vite build',
		preview: 'vite preview',
		test: 'vitest run',
		lint: 'eslint . --max-warnings=0',
	};
	if (ctx.answers.extras.tests) {
		scripts['e2e'] = 'playwright test';
	}
	return {
		name: app.name,
		version: '0.0.0',
		private: true,
		type: 'module',
		scripts,
		dependencies: sortKeys(dependencies),
		devDependencies: sortKeys(devDependencies),
	};
}

// shadcn/ui's neutral theme: components read these variables, so restyling the app means editing them, not every
// component.
export const shadcnTheme = `@import 'tailwindcss';
@import 'tw-animate-css';

@custom-variant dark (&:is(.dark *));

:root {
	--radius: 0.625rem;
	--background: oklch(1 0 0);
	--foreground: oklch(0.145 0 0);
	--card: oklch(1 0 0);
	--card-foreground: oklch(0.145 0 0);
	--popover: oklch(1 0 0);
	--popover-foreground: oklch(0.145 0 0);
	--primary: oklch(0.205 0 0);
	--primary-foreground: oklch(0.985 0 0);
	--secondary: oklch(0.97 0 0);
	--secondary-foreground: oklch(0.205 0 0);
	--muted: oklch(0.97 0 0);
	--muted-foreground: oklch(0.556 0 0);
	--accent: oklch(0.97 0 0);
	--accent-foreground: oklch(0.205 0 0);
	--destructive: oklch(0.577 0.245 27.325);
	--border: oklch(0.922 0 0);
	--input: oklch(0.922 0 0);
	--ring: oklch(0.708 0 0);
}

.dark {
	--background: oklch(0.145 0 0);
	--foreground: oklch(0.985 0 0);
	--card: oklch(0.205 0 0);
	--card-foreground: oklch(0.985 0 0);
	--popover: oklch(0.205 0 0);
	--popover-foreground: oklch(0.985 0 0);
	--primary: oklch(0.922 0 0);
	--primary-foreground: oklch(0.205 0 0);
	--secondary: oklch(0.269 0 0);
	--secondary-foreground: oklch(0.985 0 0);
	--muted: oklch(0.269 0 0);
	--muted-foreground: oklch(0.708 0 0);
	--accent: oklch(0.269 0 0);
	--accent-foreground: oklch(0.985 0 0);
	--destructive: oklch(0.704 0.191 22.216);
	--border: oklch(1 0 0 / 10%);
	--input: oklch(1 0 0 / 15%);
	--ring: oklch(0.556 0 0);
}

@theme inline {
	--radius-sm: calc(var(--radius) - 4px);
	--radius-md: calc(var(--radius) - 2px);
	--radius-lg: var(--radius);
	--radius-xl: calc(var(--radius) + 4px);
	--color-background: var(--background);
	--color-foreground: var(--foreground);
	--color-card: var(--card);
	--color-card-foreground: var(--card-foreground);
	--color-popover: var(--popover);
	--color-popover-foreground: var(--popover-foreground);
	--color-primary: var(--primary);
	--color-primary-foreground: var(--primary-foreground);
	--color-secondary: var(--secondary);
	--color-secondary-foreground: var(--secondary-foreground);
	--color-muted: var(--muted);
	--color-muted-foreground: var(--muted-foreground);
	--color-accent: var(--accent);
	--color-accent-foreground: var(--accent-foreground);
	--color-destructive: var(--destructive);
	--color-border: var(--border);
	--color-input: var(--input);
	--color-ring: var(--ring);
}

@layer base {
	* {
		@apply border-border outline-ring/50;
	}

	body {
		@apply bg-background text-foreground;
	}
}
`;
