import type { Context } from '../context.ts';
import { securityHeaders } from './security-headers.ts';
import { appDir, deploys, frontendHost, type NextApp } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { node } from '../versions.ts';
import { addE2e, hasExample, shadcnComponentsJson, sortKeys } from './frontend.ts';
import { globalStyles } from './react.ts';

export function next(ctx: Context): void {
	for (const app of ctx.frontends) {
		if (app.framework === 'next') {
			addApp(ctx, app);
		}
	}
}

function addApp(ctx: Context, app: NextApp): void {
	const { project } = ctx;
	const dir = appDir(app);
	const shadcn = app.options.uiLibrary === 'shadcn';
	const example = hasExample(ctx);
	const backend = ctx.backends[0];
	const apiUrl = backend ? `http://localhost:${ctx.ports.get(backend.name)}` : '';
	const vars = {
		...ctx.vars,
		appTitle: toPascalCase(ctx.answers.name),
		contractPackage: `@${ctx.answers.name}/api-client`,
		apiUrl,
		// Route folders that copyTemplate can't spell: [...path] catches every /api path.
		catchall: '[...path]',
		oidcIssuer: `http://localhost:8080/realms/${ctx.answers.name}`,
		oidcClientId: `${ctx.answers.name}-web`,
	};

	project.copyTemplate(ctx.template('next/base'), dir, vars);
	if (shadcn) {
		// The same components as the Vite app: shadcn/ui doesn't differ between the two.
		project.copyTemplate(ctx.template('react/shadcn'), dir, vars);
		project.mergeJson(
			`${dir}/components.json`,
			shadcnComponentsJson(true, 'src/app/globals.css'),
		);
	}
	if (ctx.contract) {
		project.copyTemplate(ctx.template('next/contract'), dir, vars);
	}
	if (example) {
		project.copyTemplate(ctx.template('next/example-common'), dir, vars);
		project.copyTemplate(
			ctx.template(shadcn ? 'next/example-shadcn' : 'next/example-plain'),
			dir,
			vars,
		);
	}

	if (ctx.auth !== 'none') {
		project.copyTemplate(ctx.template('next/auth-common'), dir, vars);
		project.copyTemplate(ctx.template(`next/auth-${ctx.auth}`), dir, vars);
		project.addFile(`${dir}/src/proxy.ts`, proxy(ctx));
	}
	project.addFile(`${dir}/src/app/globals.css`, globalStyles(app, ctx.auth !== 'none'));
	project.addFile(`${dir}/src/app/layout.tsx`, layout(ctx, app));
	project.addFile(`${dir}/src/app/page.tsx`, homePage(example));
	project.addFile(...unitTest(dir, example));
	project.addFile(`${dir}/vitest.config.ts`, vitestConfig);
	// With sign-in, src/app/api/[...path]/route.ts forwards /api instead, adding the access token.
	const onServer = deploys(ctx.answers) && frontendHost(ctx.answers, app) === 'server';
	project.addFile(
		`${dir}/next.config.ts`,
		nextConfig(ctx.auth === 'none' ? apiUrl : '', onServer),
	);
	project.addFile(`${dir}/.env.example`, envExample(ctx, apiUrl));
	if (app.options.styling === 'tailwind') {
		project.addFile(
			`${dir}/postcss.config.mjs`,
			"export default { plugins: { '@tailwindcss/postcss': {} } };\n",
		);
	}
	project.mergeJson(`${dir}/package.json`, packageJson(ctx, app));

	if (ctx.answers.extras.tests) {
		addE2e(ctx, app);
	}

	project.addRecipe({
		group: 'run',
		name: app.name,
		params: '*args',
		doc: `Run only ${app.name}`,
		lines: [ctx.pm.run(app, 'dev', '{{ args }}')],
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

function layout(ctx: Context, app: NextApp): string {
	const title = toPascalCase(ctx.answers.name);
	const tailwind = app.options.styling === 'tailwind';
	const headerClass = tailwind
		? 'flex items-center gap-6 border-b border-neutral-200 px-6 py-4'
		: 'header';
	const mainClass = tailwind ? 'mx-auto max-w-4xl p-6' : 'main';
	const nav = hasExample(ctx)
		? '\n\t\t\t\t\t\t<Link href="/products">Products</Link>\n\t\t\t\t\t'
		: '';
	const account = accountMenu(ctx, tailwind);
	return `import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';${account.imports}
import './globals.css';

export const metadata: Metadata = { title: '${title}' };

export default ${account.lookup ? 'async ' : ''}function RootLayout({ children }: { children: ReactNode }) {${account.lookup}
	return (
		<html lang="en">
			<body>
				<header className="${headerClass}">
					<Link href="/">
						<strong>${title}</strong>
					</Link>
					<nav>${nav}</nav>${account.markup}
				</header>
				<main className="${mainClass}">{children}</main>
			</body>
		</html>
	);
}
`;
}

function accountMenu(
	ctx: Context,
	tailwind: boolean,
): { imports: string; lookup: string; markup: string } {
	if (ctx.auth === 'none') {
		return { imports: '', lookup: '', markup: '' };
	}
	const imports =
		ctx.auth === 'oidc'
			? "\nimport { cookies } from 'next/headers';\nimport { openSession, sessionCookie } from '@/lib/session';"
			: "\nimport { supabase, supabaseConnected } from '@/lib/supabase';";
	const lookup =
		ctx.auth === 'oidc'
			? '\n\tconst name = (await openSession((await cookies()).get(sessionCookie)?.value))?.name;'
			: `
	const claims = supabaseConnected ? (await (await supabase()).auth.getClaims()).data?.claims : undefined;
	const name = typeof claims?.email === 'string' ? claims.email : undefined;`;
	// Plain links and forms: sign-in and sign-out are route handlers, not pages to prefetch.
	const signInHref = ctx.auth === 'oidc' ? '/auth/sign-in' : '/sign-in';
	return {
		imports,
		lookup,
		markup: `
					<div className="${tailwind ? 'ml-auto flex items-center gap-3' : 'account'}">
						{name ? (
							<>
								<span>{name}</span>
								<form action="/auth/sign-out" method="post">
									<button type="submit">Sign out</button>
								</form>
							</>
						) : (
							<a href="${signInHref}">Sign in</a>
						)}
					</div>`,
	};
}

function proxy(ctx: Context): string {
	// Pages that change data; the API checks again, this only spares a form that can't be saved.
	const signInFirst = hasExample(ctx) ? '[/^\\/products\\/(new|\\d+)$/]' : '[]';
	const matcher =
		"// Everything but build output and icons.\nexport const config = { matcher: ['/((?!_next/static|_next/image|icon.svg|favicon.ico).*)'] };";
	if (ctx.auth === 'oidc') {
		return `import { type NextRequest, NextResponse } from 'next/server';
import { refreshSession } from '@/lib/oidc';
import { openSession, sealSession, sessionCookie, sessionCookieOptions } from '@/lib/session';

const signInFirst: RegExp[] = ${signInFirst};

/** Renews access tokens shortly before they expire, and sends signed-out users to sign in before pages that need it. */
export async function proxy(request: NextRequest) {
	let session = await openSession(request.cookies.get(sessionCookie)?.value);
	let renewed: string | null | undefined;
	if (session && session.expiresAt < Date.now() + 60_000) {
		session = await refreshSession(session);
		renewed = session ? await sealSession(session) : null;
		// So the page or /api call behind this request already sees the new token.
		if (renewed) {
			request.cookies.set(sessionCookie, renewed);
		} else {
			request.cookies.delete(sessionCookie);
		}
	}

	const { pathname, search } = request.nextUrl;
	const response =
		!session && signInFirst.some((pattern) => pattern.test(pathname))
			? NextResponse.redirect(
					new URL(\`/auth/sign-in?\${new URLSearchParams({ returnTo: pathname + search }).toString()}\`, request.url),
				)
			: NextResponse.next({ request });
	if (renewed) {
		response.cookies.set(sessionCookie, renewed, sessionCookieOptions);
	} else if (renewed === null) {
		response.cookies.delete(sessionCookie);
	}
	return response;
}

${matcher}
`;
	}
	return `import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { supabaseConnected, supabaseKey, supabaseUrl } from '@/lib/supabase';

const signInFirst: RegExp[] = ${signInFirst};

/** Keeps the Supabase session fresh, and sends signed-out users to sign in before pages that need it. */
export async function proxy(request: NextRequest) {
	let response = NextResponse.next({ request });
	let signedIn = false;
	if (supabaseConnected) {
		const client = createServerClient(supabaseUrl, supabaseKey, {
			cookies: {
				getAll: () => request.cookies.getAll(),
				setAll(list) {
					for (const { name, value } of list) {
						request.cookies.set(name, value);
					}
					response = NextResponse.next({ request });
					for (const { name, value, options } of list) {
						response.cookies.set(name, value, options);
					}
				},
			},
		});
		// Checks the token's signature and refreshes it if needed; don't put code between this and createServerClient.
		const { data } = await client.auth.getClaims();
		signedIn = Boolean(data?.claims);
	}

	const { pathname, search } = request.nextUrl;
	if (!signedIn && signInFirst.some((pattern) => pattern.test(pathname))) {
		return NextResponse.redirect(
			new URL(\`/sign-in?\${new URLSearchParams({ returnTo: pathname + search }).toString()}\`, request.url),
		);
	}
	return response;
}

${matcher}
`;
}

function homePage(example: boolean): string {
	if (example) {
		return `import { redirect } from 'next/navigation';

export default function HomePage() {
	redirect('/products');
}
`;
	}
	return `export default function HomePage() {
	return (
		<>
			<h1>It works.</h1>
			<p>
				Add your first page under <code>src/app/</code>.
			</p>
		</>
	);
}
`;
}

function unitTest(dir: string, example: boolean): [string, string] {
	if (example) {
		return [
			`${dir}/src/lib/validation-errors.test.ts`,
			`import { describe, expect, it } from 'vitest';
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
`,
		];
	}
	return [
		`${dir}/src/app/page.test.tsx`,
		`import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import HomePage from './page';

it('shows the home page', () => {
	render(<HomePage />);

	expect(screen.getByRole('heading', { name: 'It works.' })).toBeInTheDocument();
});
`,
	];
}

// Vitest runs components in a fake browser; Next.js itself isn't involved, so async server components aren't
// unit-tested here. Playwright covers them.
const vitestConfig = `import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [react()],
	resolve: { alias: { '@': '/src' } },
	test: {
		environment: 'jsdom',
		setupFiles: ['src/test-setup.ts'],
		include: ['src/**/*.test.{ts,tsx}'],
	},
});
`;

function nextConfig(apiUrl: string, standalone: boolean): string {
	const headers = `
	// Production only: next dev runs code a strict policy reports on every page. See docs/deploy.md.
	async headers() {
		return process.env['NODE_ENV'] === 'production'
			? [{ source: '/:path*', headers: securityHeaders }]
			: [];
	},`;
	const headerList = `
const securityHeaders = [
${securityHeaders.map(([key, value]) => `\t{ key: '${key}', value: "${value}" },`).join('\n')}
];
`;
	// next dev would otherwise write its own AGENTS.md into this folder; the root AGENTS.md says the same.
	const agentFiles = `	agentRules: false,
	experimental: { agentUpgrade: false },${
		standalone
			? `
	// The server image runs the standalone build (its Dockerfile sets NEXT_STANDALONE); next start, used
	// locally and in tests, can't run it.
	...(process.env['NEXT_STANDALONE'] ? { output: 'standalone' } : {}),`
			: ''
	}`;
	if (!apiUrl) {
		return `import type { NextConfig } from 'next';
${headerList}
const config: NextConfig = {
${agentFiles}${headers}
};

export default config;
`;
	}
	return `import type { NextConfig } from 'next';

// Deployments set API_URL; locally the API runs on its development port.
const apiUrl = process.env['API_URL'] ?? '${apiUrl}';
${headerList}
const config: NextConfig = {
${agentFiles}${headers}
	// Browser calls to /api reach the API through this site, so there's no CORS to configure.
	async rewrites() {
		return [{ source: '/api/:path*', destination: \`\${apiUrl}/api/:path*\` }];
	},
};

export default config;
`;
}

function envExample(ctx: Context, apiUrl: string): string {
	const auth = {
		none: '',
		oidc: `
# The OpenID Connect provider: the Keycloak in compose.yaml locally (see docs/auth.md).
OIDC_ISSUER=http://localhost:8080/realms/${ctx.answers.name}
OIDC_CLIENT_ID=${ctx.answers.name}-web
# Encrypts the session cookie. Random per environment; just secrets-sync fills it in.
SESSION_SECRET=
`,
		supabase: `
# From your Supabase project's API settings (see docs/auth.md). Empty means "not connected yet".
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
`,
	}[ctx.auth];
	return `# This app's settings. just secrets-sync writes them to .env.local from team-secrets.
# Only names starting with NEXT_PUBLIC_ reach the browser; everything else stays on the server.
${apiUrl ? `API_URL=${apiUrl}\n` : ''}${auth}`;
}

function packageJson(ctx: Context, app: NextApp): Record<string, unknown> {
	const port = ctx.ports.get(app.name);
	const dependencies: Record<string, string> = {
		next: node.next,
		react: node.react,
		'react-dom': node.react,
	};
	if (ctx.contract) {
		dependencies[`@${ctx.answers.name}/api-client`] = ctx.pm.workspaceDependency;
		dependencies['openapi-fetch'] = node.openapiFetch;
	}
	const devDependencies: Record<string, string> = {
		'@eslint/js': node.eslintJs,
		'@next/eslint-plugin-next': node.nextEslint,
		'@testing-library/dom': node.testingLibraryDom,
		'@testing-library/jest-dom': node.testingLibraryJestDom,
		'@testing-library/react': node.testingLibraryReact,
		'@types/node': node.nodeTypes,
		'@types/react': node.reactTypes,
		'@types/react-dom': node.reactDomTypes,
		'@vitejs/plugin-react': node.vitePluginReact,
		eslint: node.eslint,
		'eslint-plugin-jsx-a11y': node.eslintJsxA11y,
		'eslint-plugin-react-hooks': node.eslintReactHooks,
		globals: node.globals,
		jsdom: node.jsdom,
		typescript: node.typescript,
		'typescript-eslint': node.typescriptEslint,
		vite: node.vite,
		vitest: node.vitest,
	};
	if (app.options.styling === 'tailwind') {
		devDependencies['@tailwindcss/postcss'] = node.tailwind;
		devDependencies['postcss'] = node.postcss;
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
	if (ctx.auth === 'oidc') {
		dependencies['jose'] = node.jose;
		dependencies['openid-client'] = node.openidClient;
	}
	if (ctx.auth === 'supabase') {
		dependencies['@supabase/ssr'] = node.supabaseSsr;
		dependencies['@supabase/supabase-js'] = node.supabaseJs;
	}
	if (ctx.answers.extras.tests) {
		devDependencies['@playwright/test'] = node.playwright;
	}

	const scripts: Record<string, string> = {
		dev: `next dev --port ${port}`,
		build: 'next build',
		start: `next start --port ${port}`,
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
