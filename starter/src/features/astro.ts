import type { Context } from '../context.ts';
import type { AstroApp } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { node } from '../versions.ts';
import { addE2e, sortKeys } from './frontend.ts';

export function astro(ctx: Context): void {
	for (const app of ctx.frontends) {
		if (app.framework === 'astro') {
			addApp(ctx, app);
		}
	}
}

function addApp(ctx: Context, app: AstroApp): void {
	const { project } = ctx;
	const dir = app.name;
	const { cms } = app.options;
	const sanity = cms === 'sanity';
	const example = ctx.answers.content === 'example';
	const vars = { ...ctx.vars, appTitle: toPascalCase(ctx.answers.name) };

	project.copyTemplate(ctx.template('astro/base'), dir, vars);
	if (sanity) {
		project.copyTemplate(ctx.template('astro/sanity'), dir, vars);
	} else {
		project.copyTemplate(ctx.template('astro/blog'), dir, vars);
		if (example) {
			project.copyTemplate(ctx.template('astro/blog-posts'), dir, vars);
		} else {
			project.addFile(`${dir}/src/content/posts/.gitkeep`, '');
		}
	}
	if (cms === 'sveltia') {
		project.copyTemplate(ctx.template('astro/sveltia'), dir, vars);
		project.addFile(`${dir}/public/admin/config.yml`, sveltiaConfig(ctx, dir));
	}
	if (cms === 'pages') {
		// Pages CMS reads its config from the repository root, so paths include the app's folder.
		project.addFile('.pages.yml', pagesConfig(dir));
	}

	project.addFile(`${dir}/src/styles/global.css`, globalStyles(app));
	project.addFile(`${dir}/src/layouts/base-layout.astro`, layout(ctx, app));
	project.addFile(`${dir}/src/pages/index.astro`, sanity ? sanityIndex(app) : gitIndex(app));
	project.addFile(`${dir}/src/pages/posts/[slug].astro`, sanity ? sanityPost(app) : gitPost(app));
	project.addFile(`${dir}/astro.config.mjs`, astroConfig(ctx, app));
	project.addFile(`${dir}/vitest.config.ts`, vitestConfig);
	project.addFile(`${dir}/.env.example`, envExample(sanity));
	project.mergeJson(`${dir}/package.json`, packageJson(ctx, app));

	if (ctx.answers.extras.tests) {
		addE2e(ctx, app, { spec: e2eSpec(sanity, example), withApi: false });
	}

	project.addRecipe({
		group: 'run',
		name: app.name,
		params: '*args',
		doc: `Run only ${app.name}; pass --open to open a browser`,
		lines: [`pnpm --filter ${app.name} dev {{ args }}`],
	});
	project.addCheck('build', `pnpm --filter ${app.name} build`);
	project.addCheck('lint', `pnpm --filter ${app.name} lint`);
	if (ctx.answers.extras.tests) {
		project.addCheck('test', `pnpm --filter ${app.name} test`);
	}
}

function globalStyles(app: AstroApp): string {
	if (app.options.styling === 'tailwind') {
		return `@import 'tailwindcss';
${app.options.uiLibrary === 'daisyui' ? "@plugin 'daisyui';\n" : ''}@plugin '@tailwindcss/typography';
`;
	}
	return `*,
*::before,
*::after {
	box-sizing: border-box;
}

body {
	margin: 0;
	font-family: system-ui, sans-serif;
	line-height: 1.6;
}

.header {
	display: flex;
	align-items: center;
	gap: 1.5rem;
	padding: 1rem 1.5rem;
	border-bottom: 1px solid #e5e5e5;
}

.header a {
	color: inherit;
	text-decoration: none;
}

.main {
	max-width: 44rem;
	margin: 0 auto;
	padding: 1.5rem;
}

.posts {
	list-style: none;
	padding: 0;
}

.posts li {
	padding: 1rem 0;
	border-bottom: 1px solid #e5e5e5;
}

.posts p,
.meta {
	margin: 0.25rem 0 0;
	color: #525252;
}
`;
}

/** Class names per styling choice, so the pages read the same in every variant. */
function classes(app: AstroApp) {
	const tailwind = app.options.styling === 'tailwind';
	const daisy = app.options.uiLibrary === 'daisyui';
	return {
		header: daisy
			? 'navbar border-b border-base-300 px-6'
			: tailwind
				? 'flex items-center gap-6 border-b border-neutral-200 px-6 py-4'
				: 'header',
		main: tailwind ? 'mx-auto max-w-2xl p-6' : 'main',
		h1: tailwind ? 'text-3xl font-bold' : '',
		note: tailwind ? 'mt-4' : '',
		list: tailwind ? 'mt-6 divide-y divide-neutral-200' : 'posts',
		item: tailwind ? 'py-4' : '',
		link: tailwind ? 'text-lg font-semibold hover:underline' : '',
		meta: tailwind ? 'mt-1 text-sm text-neutral-500' : 'meta',
		article: tailwind ? 'prose' : '',
	};
}

function attr(name: string, value: string): string {
	return value ? ` ${name}="${value}"` : '';
}

function layout(ctx: Context, app: AstroApp): string {
	const c = classes(app);
	const title = toPascalCase(ctx.answers.name);
	return `---
import '@/styles/global.css';

interface Props {
	title?: string;
	description?: string;
}

const { title, description } = Astro.props;
---

<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
		<title>{title ? \`\${title} · ${title}\` : '${title}'}</title>
		{description && <meta name="description" content={description} />}
	</head>
	<body>
		<header${attr('class', c.header)}>
			<a href="/"><strong>${title}</strong></a>
		</header>
		<main${attr('class', c.main)}>
			<slot />
		</main>
	</body>
</html>
`;
}

function gitIndex(app: AstroApp): string {
	const c = classes(app);
	return `---
import { getCollection } from 'astro:content';
import BaseLayout from '@/layouts/base-layout.astro';
import { formatDate } from '@/lib/format-date';

const posts = (await getCollection('posts')).sort(
	(a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
);
---

<BaseLayout>
	<h1${attr('class', c.h1)}>Posts</h1>
	{posts.length === 0 && <p${attr('class', c.note)}>No posts yet.</p>}
	<ul${attr('class', c.list)}>
		{
			posts.map((post) => (
				<li${attr('class', c.item)}>
					<a${attr('class', c.link)} href={\`/posts/\${post.id}/\`}>{post.data.title}</a>
					<p${attr('class', c.meta)}>
						<time datetime={post.data.date.toISOString()}>{formatDate(post.data.date)}</time>
						{post.data.description && <> · {post.data.description}</>}
					</p>
				</li>
			))
		}
	</ul>
</BaseLayout>
`;
}

function gitPost(app: AstroApp): string {
	const c = classes(app);
	return `---
import { type CollectionEntry, getCollection, render } from 'astro:content';
import BaseLayout from '@/layouts/base-layout.astro';
import { formatDate } from '@/lib/format-date';

interface Props {
	post: CollectionEntry<'posts'>;
}

export async function getStaticPaths() {
	const posts = await getCollection('posts');
	return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}

const { post } = Astro.props;
const { Content } = await render(post);
---

<BaseLayout title={post.data.title} description={post.data.description}>
	<article${attr('class', c.article)}>
		<h1>{post.data.title}</h1>
		<p${attr('class', c.meta)}>
			<time datetime={post.data.date.toISOString()}>{formatDate(post.data.date)}</time>
		</p>
		<Content />
	</article>
</BaseLayout>
`;
}

function sanityIndex(app: AstroApp): string {
	const c = classes(app);
	return `---
import BaseLayout from '@/layouts/base-layout.astro';
import { formatDate } from '@/lib/format-date';
import { getPosts, sanityConfigured } from '@/sanity/posts';

const posts = await getPosts();
---

<BaseLayout>
	<h1${attr('class', c.h1)}>Posts</h1>
	{
		!sanityConfigured && (
			<p${attr('class', c.note)} role="alert">Sanity isn't connected yet: see docs/web.md. Until then the site builds without posts.</p>
		)
	}
	{sanityConfigured && posts.length === 0 && <p${attr('class', c.note)}>No posts yet. Write one at /admin.</p>}
	<ul${attr('class', c.list)}>
		{
			posts.map((post) => (
				<li${attr('class', c.item)}>
					<a${attr('class', c.link)} href={\`/posts/\${post.slug}/\`}>{post.title}</a>
					<p${attr('class', c.meta)}>
						<time datetime={post.publishedAt}>{formatDate(new Date(post.publishedAt))}</time>
						{post.description && <> · {post.description}</>}
					</p>
				</li>
			))
		}
	</ul>
</BaseLayout>
`;
}

function sanityPost(app: AstroApp): string {
	const c = classes(app);
	return `---
import { toHTML } from '@portabletext/to-html';
import BaseLayout from '@/layouts/base-layout.astro';
import { formatDate } from '@/lib/format-date';
import { getPosts, type Post } from '@/sanity/posts';

interface Props {
	post: Post;
}

// Pages are built from the content at build time: publishing in Sanity needs a new build to show up.
export async function getStaticPaths() {
	const posts = await getPosts();
	return posts.map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

const { post } = Astro.props;
---

<BaseLayout title={post.title} description={post.description}>
	<article${attr('class', c.article)}>
		<h1>{post.title}</h1>
		<p${attr('class', c.meta)}>
			<time datetime={post.publishedAt}>{formatDate(new Date(post.publishedAt))}</time>
		</p>
		<Fragment set:html={toHTML(post.body ?? [])} />
	</article>
</BaseLayout>
`;
}

function astroConfig(ctx: Context, app: AstroApp): string {
	const port = ctx.ports.get(app.name);
	const tailwind = app.options.styling === 'tailwind';
	const sanity = app.options.cms === 'sanity';
	const imports = [
		...(sanity
			? ["import react from '@astrojs/react';", "import sanity from '@sanity/astro';"]
			: []),
		...(tailwind ? ["import tailwindcss from '@tailwindcss/vite';"] : []),
		"import { defineConfig } from 'astro/config';",
		...(sanity ? ["import { loadEnv } from 'vite';"] : []),
	];
	const env = sanity
		? `
// astro.config.mjs runs before Astro loads .env files, so it reads them itself.
const env = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), '');
`
		: '';
	const integrations = sanity
		? `
	integrations: [
		sanity({
			// A placeholder until the project is connected keeps the build working; see docs/web.md.
			projectId: env.PUBLIC_SANITY_PROJECT_ID || 'not-connected',
			dataset: env.PUBLIC_SANITY_DATASET || 'production',
			apiVersion: '2026-12-01',
			// Static builds fetch once, so they always want the freshest content rather than the CDN's.
			useCdn: false,
			// The Studio editors use. Hash routing lets it work on a static site with no server.
			studioBasePath: '/admin',
			studioRouterHistory: 'hash',
		}),
		react(),
	],`
		: '';
	return `// @ts-check
${imports.join('\n')}
${env}
export default defineConfig({${integrations}
	server: { port: ${port} },${tailwind ? '\n\tvite: { plugins: [tailwindcss()] },' : ''}
});
`;
}

const vitestConfig = `/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// Astro's own Vite setup, so tests resolve imports the same way the site does.
export default getViteConfig({
	test: { include: ['src/**/*.test.ts'] },
});
`;

function envExample(sanity: boolean): string {
	if (!sanity) {
		return `# This app's settings. just secrets-sync writes them to .env.local from team-secrets.
# Only names starting with PUBLIC_ reach the browser; everything else stays in the build.
`;
	}
	return `# This app's settings. just secrets-sync writes them to .env.local from team-secrets.
# Only names starting with PUBLIC_ reach the browser; everything else stays in the build.

# From sanity.io/manage once the project exists (see docs/web.md). Empty means "not connected yet".
PUBLIC_SANITY_PROJECT_ID=
PUBLIC_SANITY_DATASET=production
`;
}

function e2eSpec(sanity: boolean, example: boolean): string {
	if (example && !sanity) {
		return `import { expect, test } from '@playwright/test';

test('open a post from the list', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Hello, world' }).click();

	await expect(page.getByRole('heading', { level: 1, name: 'Hello, world' })).toBeVisible();
});
`;
	}
	return `import { expect, test } from '@playwright/test';

test('the site starts', async ({ page }) => {
	await page.goto('/');

	await expect(page.getByRole('heading', { name: 'Posts' })).toBeVisible();
});
`;
}

function sveltiaConfig(ctx: Context, dir: string): string {
	const owner = ctx.answers.github.create ? ctx.answers.github.owner : undefined;
	const repo = owner ? `${owner}/${ctx.answers.name}` : `OWNER/${ctx.answers.name}`;
	return `# yaml-language-server: $schema=https://unpkg.com/@sveltia/cms/schema/sveltia-cms.json
# Sveltia CMS, at /admin. Edits are commits to this repository. See docs/web.md.

backend:
  name: github
  repo: ${repo}
  # Signing in with GitHub needs a small auth service; until it exists, editors can sign in with a token.
  # base_url: https://sveltia-cms-auth.<your-account>.workers.dev

media_folder: /${dir}/public/media
public_folder: /media

collections:
  - name: posts
    label: Posts
    label_singular: Post
    folder: /${dir}/src/content/posts
    create: true
    slug: '{{slug}}'
    fields:
      - { label: Title, name: title, widget: string }
      - { label: Date, name: date, widget: datetime, type: date }
      - { label: Description, name: description, widget: text, required: false }
      - { label: Body, name: body, widget: richtext }
`;
}

function pagesConfig(dir: string): string {
	return `# Pages CMS (pagescms.org). Edits are commits to this repository. See docs/web.md.
media:
  input: ${dir}/public/media
  output: /media

content:
  - name: posts
    label: Posts
    type: collection
    path: ${dir}/src/content/posts
    fields:
      - name: title
        type: string
        required: true
      - name: date
        type: date
        required: true
      - name: description
        type: text
      - name: body
        type: rich-text
`;
}

function packageJson(ctx: Context, app: AstroApp): Record<string, unknown> {
	const port = ctx.ports.get(app.name);
	const sanity = app.options.cms === 'sanity';
	const dependencies: Record<string, string> = { astro: node.astro };
	const devDependencies: Record<string, string> = {
		'@astrojs/check': node.astroCheck,
		'@types/node': node.nodeTypes,
		'@eslint/js': node.eslintJs,
		eslint: node.eslint,
		'eslint-plugin-astro': node.eslintAstro,
		'eslint-plugin-jsx-a11y': node.eslintJsxA11y,
		globals: node.globals,
		typescript: node.typescript,
		'typescript-eslint': node.typescriptEslint,
		vitest: node.vitest,
	};
	if (app.options.styling === 'tailwind') {
		devDependencies['@tailwindcss/typography'] = node.tailwindTypography;
		devDependencies['@tailwindcss/vite'] = node.tailwindVite;
		devDependencies['tailwindcss'] = node.tailwind;
	}
	if (app.options.uiLibrary === 'daisyui') {
		devDependencies['daisyui'] = node.daisyui;
	}
	if (sanity) {
		Object.assign(dependencies, {
			'@astrojs/react': node.astroReact,
			'@portabletext/to-html': node.portableTextToHtml,
			'@sanity/astro': node.sanityAstro,
			'@sanity/client': node.sanityClient,
			react: node.react,
			'react-dom': node.react,
			'react-is': node.reactIs,
			sanity: node.sanity,
			'styled-components': node.styledComponents,
		});
		Object.assign(devDependencies, {
			'@types/react': node.reactTypes,
			'@types/react-dom': node.reactDomTypes,
			'@types/react-is': node.reactIsTypes,
			vite: node.vite,
		});
	}
	if (ctx.answers.extras.tests) {
		devDependencies['@playwright/test'] = node.playwright;
	}
	// Astro backgrounds `astro dev` when it detects an AI agent, so Playwright and `geek dev` would see it exit at once.
	// --ignore-lock keeps it in the foreground; both already stop it themselves.
	const scripts: Record<string, string> = {
		dev: `astro dev --port ${port} --ignore-lock`,
		build: 'astro check && astro build',
		preview: `astro preview --port ${port}`,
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
