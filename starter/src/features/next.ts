import type { Context } from '../context.ts';
import type { NextApp } from '../model.ts';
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
	const dir = app.name;
	const shadcn = app.options.uiLibrary === 'shadcn';
	const example = hasExample(ctx);
	const backend = ctx.backends[0];
	const apiUrl = backend ? `http://localhost:${ctx.ports.get(backend.name)}` : '';
	const vars = {
		...ctx.vars,
		appTitle: toPascalCase(ctx.answers.name),
		contractPackage: `@${ctx.answers.name}/api-client`,
		apiUrl,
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

	project.addFile(`${dir}/src/app/globals.css`, globalStyles(app));
	project.addFile(`${dir}/src/app/layout.tsx`, layout(ctx, app));
	project.addFile(`${dir}/src/app/page.tsx`, homePage(example));
	project.addFile(...unitTest(dir, example));
	project.addFile(`${dir}/vitest.config.ts`, vitestConfig);
	project.addFile(`${dir}/next.config.ts`, nextConfig(apiUrl));
	project.addFile(`${dir}/.env.example`, envExample(apiUrl));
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
		lines: [`pnpm --filter ${app.name} dev {{ args }}`],
	});
	if (shadcn) {
		project.addRecipe({
			group: 'tools',
			name: 'shadcn',
			params: '*args',
			doc: 'Add shadcn/ui components, e.g. just shadcn add dialog',
			workingDirectory: dir,
			lines: ['pnpm dlx shadcn@latest {{ args }}'],
		});
	}
	project.addCheck('build', `pnpm --filter ${app.name} build`);
	project.addCheck('lint', `pnpm --filter ${app.name} lint`);
	if (ctx.answers.extras.tests) {
		project.addCheck('test', `pnpm --filter ${app.name} test`);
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
	return `import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: '${title}' };

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body>
				<header className="${headerClass}">
					<Link href="/">
						<strong>${title}</strong>
					</Link>
					<nav>${nav}</nav>
				</header>
				<main className="${mainClass}">{children}</main>
			</body>
		</html>
	);
}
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

function nextConfig(apiUrl: string): string {
	if (!apiUrl) {
		return `import type { NextConfig } from 'next';

const config: NextConfig = {};

export default config;
`;
	}
	return `import type { NextConfig } from 'next';

// Deployments set API_URL; locally the API runs on its development port.
const apiUrl = process.env['API_URL'] ?? '${apiUrl}';

const config: NextConfig = {
	// Browser calls to /api reach the API through this site, so there's no CORS to configure.
	async rewrites() {
		return [{ source: '/api/:path*', destination: \`\${apiUrl}/api/:path*\` }];
	},
};

export default config;
`;
}

function envExample(apiUrl: string): string {
	return `# This app's settings. just secrets-sync writes them to .env.local from team-secrets.
# Only names starting with NEXT_PUBLIC_ reach the browser; everything else stays on the server.
${apiUrl ? `API_URL=${apiUrl}\n` : ''}`;
}

function packageJson(ctx: Context, app: NextApp): Record<string, unknown> {
	const port = ctx.ports.get(app.name);
	const dependencies: Record<string, string> = {
		next: node.next,
		react: node.react,
		'react-dom': node.react,
	};
	if (ctx.contract) {
		dependencies[`@${ctx.answers.name}/api-client`] = 'workspace:*';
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
