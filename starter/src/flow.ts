import * as p from '@clack/prompts';
import pc from 'picocolors';
import type { UserConfig } from './config.ts';
import {
	appDir,
	type AngularApp,
	type Answers,
	type App,
	type AspnetApp,
	type AstroApp,
	type Auth,
	authLabels,
	type Content,
	type Database,
	defaultBranches,
	defaultExtras,
	defaultSkillCategories,
	type Extras,
	type FrontendApp,
	type ReactApp,
	type SqlDatabase,
	databaseHostingLabels,
	databaseLabels,
	deploys,
	frontendHost,
	frontendHostsFor,
	frontendHostLabels,
	type Hosting,
	sqlDatabaseOf,
	packageManagerLabels,
	type PackageManager,
	type SkillsCatalog,
	type WordpressApp,
	wordpressOf,
} from './model.ts';
import { validateAppName, validateProjectName } from './naming.ts';
import {
	onWordpressOrg,
	wordpressDefaults,
	wordpressFeatures,
	wordpressFeaturesFor,
} from './wordpress.ts';

export class Cancelled extends Error {}

/** Turns clack's cancel symbol (Ctrl+C, Esc) into an exception, so every prompt doesn't need its own check. */
export async function ask<T>(prompt: Promise<T>): Promise<Exclude<T, symbol>> {
	const value = await prompt;
	if (p.isCancel(value)) {
		throw new Cancelled();
	}
	return value as Exclude<T, symbol>;
}

export type FlowEnvironment = {
	config: UserConfig;
	/** Returns a problem with the name (folder exists, repository exists…), or undefined when it's free. */
	checkName: (name: string) => Promise<string | undefined>;
	/** The personal GitHub account gh is logged in with, if any. */
	ghUser?: string;
	/** team-skills' catalog, when the user has access to one. */
	skills?: SkillsCatalog;
	initialName?: string;
};

export async function askName(env: FlowEnvironment, initial?: string): Promise<string> {
	for (;;) {
		const name = await ask(
			p.text({
				message: 'Project name',
				placeholder: 'my-app',
				initialValue: initial,
				validate: (value) => validateProjectName(value ?? ''),
			}),
		);
		const problem = await env.checkName(name);
		if (!problem) {
			return name;
		}
		p.log.warn(problem);
		initial = name;
	}
}

async function askContent(initial: Content): Promise<Content> {
	return ask(
		p.select<Content>({
			message: 'Start with',
			initialValue: initial,
			options: [
				{
					value: 'example',
					label: 'An example',
					hint: 'a small working feature to learn from, easy to delete',
				},
				{ value: 'clean', label: 'Clean', hint: 'just the skeleton' },
			],
		}),
	);
}

const angularDefaults: AngularApp['options'] = {
	styling: 'tailwind',
	uiLibrary: 'spartan',
	rendering: 'spa',
	i18n: 'none',
};
const reactDefaults: ReactApp['options'] = { styling: 'tailwind', uiLibrary: 'shadcn' };
const astroDefaults: AstroApp['options'] = {
	styling: 'tailwind',
	uiLibrary: 'daisyui',
	cms: 'sveltia',
};
const cmsLabels: Record<AstroApp['options']['cms'], string> = {
	sveltia: 'Sveltia CMS',
	pages: 'Pages CMS',
	sanity: 'Sanity',
	none: 'Markdown files',
};
const aspnetDefaults: AspnetApp['options'] = { apiStyle: 'controllers', apiUi: 'scalar' };

export function describeApp(app: App): string {
	if (app.framework === 'wordpress') {
		const { shop, features, react, parentTheme } = app.options;
		const chosen = wordpressFeaturesFor(app.options)
			.filter((feature) => features.includes(feature))
			.map((feature) => wordpressFeatures[feature].label.toLowerCase());
		return [
			shop ? 'WordPress · WooCommerce' : 'WordPress',
			`theme ${parentTheme}`,
			...(react ? ['React'] : []),
			...(chosen.length > 0 ? [chosen.join(', ')] : []),
		].join(' · ');
	}
	if (app.framework === 'angular') {
		const styling = { tailwind: 'Tailwind', css: 'CSS', scss: 'SCSS' }[app.options.styling];
		return `Angular · ${styling}${app.options.uiLibrary === 'spartan' ? ' · Spartan UI' : ''}`;
	}
	if (app.framework === 'astro') {
		const styling = app.options.styling === 'tailwind' ? 'Tailwind' : 'CSS';
		const ui = app.options.uiLibrary === 'daisyui' ? ' · daisyUI' : '';
		return `Astro · ${styling}${ui} · ${cmsLabels[app.options.cms]}`;
	}
	if (app.framework === 'react' || app.framework === 'next') {
		const styling = app.options.styling === 'tailwind' ? 'Tailwind' : 'CSS';
		const name = app.framework === 'react' ? 'React (Vite)' : 'Next.js';
		return `${name} · ${styling}${app.options.uiLibrary === 'shadcn' ? ' · shadcn/ui' : ''}`;
	}
	const style = app.options.apiStyle === 'controllers' ? 'Controllers' : 'Minimal APIs';
	const ui = app.options.apiUi === 'scalar' ? 'Scalar' : 'Swagger UI';
	return `ASP.NET · ${style} · ${ui}`;
}

async function customizeAngular(options: AngularApp['options']): Promise<AngularApp['options']> {
	const styling = await ask(
		p.select({
			message: 'Styling',
			initialValue: options.styling,
			options: [
				{ value: 'tailwind' as const, label: 'Tailwind CSS' },
				{ value: 'css' as const, label: 'Plain CSS' },
				{ value: 'scss' as const, label: 'SCSS' },
			],
		}),
	);
	if (styling !== 'tailwind') {
		return { ...options, styling, uiLibrary: 'none' };
	}
	const uiLibrary = await ask(
		p.select({
			message: 'Components',
			initialValue: options.uiLibrary,
			options: [
				{
					value: 'spartan' as const,
					label: 'Spartan UI',
					hint: 'shadcn/ui for Angular: accessible components copied into your code',
				},
				{ value: 'none' as const, label: 'None' },
			],
		}),
	);
	return { ...options, styling, uiLibrary };
}

async function customizeReact(options: ReactApp['options']): Promise<ReactApp['options']> {
	const styling = await ask(
		p.select({
			message: 'Styling',
			initialValue: options.styling,
			options: [
				{ value: 'tailwind' as const, label: 'Tailwind CSS' },
				{ value: 'css' as const, label: 'Plain CSS' },
			],
		}),
	);
	if (styling === 'css') {
		return { styling, uiLibrary: 'none' };
	}
	const uiLibrary = await ask(
		p.select({
			message: 'Components',
			initialValue: options.uiLibrary,
			options: [
				{
					value: 'shadcn' as const,
					label: 'shadcn/ui',
					hint: 'accessible components copied into your code, yours to change',
				},
				{ value: 'none' as const, label: 'None' },
			],
		}),
	);
	return { styling, uiLibrary };
}

async function customizeAstro(options: AstroApp['options']): Promise<AstroApp['options']> {
	const cms = await ask(
		p.select<AstroApp['options']['cms']>({
			message: 'Content',
			initialValue: options.cms,
			options: [
				{
					value: 'sveltia',
					label: 'Sveltia CMS',
					hint: 'content in git, editors sign in with GitHub, nothing to host',
				},
				{
					value: 'pages',
					label: 'Pages CMS',
					hint: 'content in git, editors invited by email',
				},
				{
					value: 'sanity',
					label: 'Sanity',
					hint: 'hosted content and images, live preview',
				},
				{ value: 'none', label: 'Markdown files', hint: 'edited in the repo, no CMS' },
			],
		}),
	);
	const styling = await ask(
		p.select<AstroApp['options']['styling']>({
			message: 'Styling',
			initialValue: options.styling,
			options: [
				{ value: 'tailwind', label: 'Tailwind CSS' },
				{ value: 'css', label: 'Plain CSS' },
			],
		}),
	);
	if (styling === 'css') {
		return { styling, uiLibrary: 'none', cms };
	}
	const uiLibrary = await ask(
		p.select<AstroApp['options']['uiLibrary']>({
			message: 'Components',
			initialValue: options.uiLibrary,
			options: [
				{
					value: 'daisyui',
					label: 'daisyUI',
					hint: 'ready-made component classes for Tailwind',
				},
				{ value: 'none', label: 'None' },
			],
		}),
	);
	return { styling, uiLibrary, cms };
}

async function customizeAspnet(options: AspnetApp['options']): Promise<AspnetApp['options']> {
	const apiStyle = await ask(
		p.select({
			message: 'Endpoints',
			initialValue: options.apiStyle,
			options: [
				{
					value: 'controllers' as const,
					label: 'Controllers',
					hint: 'classes with attributes, the classic style',
				},
				{
					value: 'minimal' as const,
					label: 'Minimal APIs',
					hint: 'endpoints mapped in code, less ceremony',
				},
			],
		}),
	);
	const apiUi = await ask(
		p.select({
			message: 'API explorer',
			initialValue: options.apiUi,
			options: [
				{ value: 'scalar' as const, label: 'Scalar' },
				{ value: 'swagger' as const, label: 'Swagger UI' },
			],
		}),
	);
	return { apiStyle, apiUi };
}

async function customizeWordpress(
	options: WordpressApp['options'],
): Promise<WordpressApp['options']> {
	const shop = await ask(
		p.confirm({ message: 'A WooCommerce shop?', initialValue: options.shop }),
	);
	const available = wordpressFeaturesFor({ ...options, shop });
	const features = await ask(
		p.multiselect({
			message: 'Plugins',
			initialValues: options.features.filter((feature) => available.includes(feature)),
			required: false,
			options: available.map((feature) => ({
				value: feature,
				label: wordpressFeatures[feature].label,
				hint: wordpressFeatures[feature].hint,
			})),
		}),
	);
	const react = await ask(
		p.confirm({
			message: 'React in the plugin, for interactive parts like a product configurator?',
			initialValue: options.react,
		}),
	);
	return { ...options, shop, features, react };
}

// Asked every time, not only under Customize: the theme shapes the whole site, so a default nobody chose is a surprise.
async function askParentTheme(options: WordpressApp['options']): Promise<WordpressApp['options']> {
	const parentTheme = await ask(
		p.text({
			message:
				"Parent theme (its wordpress.org slug, or the folder a bought theme's zip unpacks to)",
			initialValue: options.parentTheme,
			validate: (value) =>
				/^[a-z0-9-]+$/.test(value ?? '')
					? undefined
					: 'Lowercase letters, digits and dashes',
		}),
	);
	const { parentThemeFrom: _, ...rest } = options;
	if ((await onWordpressOrg(parentTheme)) !== false) {
		return { ...rest, parentTheme };
	}
	const parentThemeFrom = await ask(
		p.text({
			message: `${parentTheme} isn't on wordpress.org. Where is it downloaded from (for the team's setup instructions)?`,
			placeholder: 'https://themeforest.net/downloads',
			initialValue: options.parentThemeFrom ?? '',
			validate: (value) =>
				/^https?:\/\/\S+$/.test(value ?? '') ? undefined : 'A link, starting with https://',
		}),
	);
	return { ...rest, parentTheme, parentThemeFrom };
}

async function askApp(apps: App[], existing?: App): Promise<App> {
	const kind =
		existing?.kind ??
		(await ask(
			p.select({
				message: apps.length === 0 ? 'First app' : 'Next app',
				initialValue: apps.some((app) => app.kind === 'frontend')
					? ('backend' as const)
					: ('frontend' as const),
				options: [
					{
						value: 'frontend' as const,
						label: 'Frontend',
						hint: 'Angular, React, Next.js, Astro',
					},
					{ value: 'backend' as const, label: 'Backend', hint: 'ASP.NET (C#)' },
					// WordPress renders its own pages, so it's the whole project rather than one app of several.
					...(apps.length === 0
						? [
								{
									value: 'site' as const,
									label: 'WordPress',
									hint: 'PHP, with a WooCommerce shop; the whole project',
								},
							]
						: []),
				],
			}),
		));
	const taken = apps.filter((app) => app !== existing).map((app) => app.name);
	const base = { frontend: 'web', backend: 'api', site: 'site' }[kind];
	let suggestion = base;
	for (let i = 2; taken.includes(suggestion); i++) {
		suggestion = `${base}-${i}`;
	}
	const name = await ask(
		p.text({
			message: 'Folder name',
			initialValue: existing?.name ?? suggestion,
			validate: (value) => validateAppName(value ?? '', taken),
		}),
	);

	let app: App;
	if (kind === 'site') {
		app = {
			kind,
			framework: 'wordpress',
			name,
			options: await askParentTheme(
				existing?.framework === 'wordpress' ? existing.options : wordpressDefaults,
			),
		};
	} else if (kind === 'frontend') {
		const framework = await ask(
			p.select<FrontendApp['framework']>({
				message: 'Framework',
				initialValue: existing?.kind === 'frontend' ? existing.framework : 'angular',
				options: [
					{ value: 'angular', label: 'Angular' },
					{ value: 'react', label: 'React', hint: 'single-page app with Vite' },
					{ value: 'next', label: 'Next.js', hint: 'React rendered on the server' },
					{ value: 'astro', label: 'Astro', hint: 'content sites, with a CMS' },
				],
			}),
		);
		const same = existing?.kind === 'frontend' && existing.framework === framework;
		if (framework === 'angular') {
			app = {
				kind,
				framework,
				name,
				options: same ? (existing as AngularApp).options : angularDefaults,
			};
		} else if (framework === 'astro') {
			app = {
				kind,
				framework,
				name,
				options: same ? (existing as AstroApp).options : astroDefaults,
			};
		} else {
			// React and Next.js share their options, so switching between them keeps the choices.
			const options =
				existing?.framework === 'react' || existing?.framework === 'next'
					? existing.options
					: reactDefaults;
			app = { kind, framework, name, options };
		}
	} else {
		app = {
			kind,
			framework: 'aspnet',
			name,
			options: existing?.framework === 'aspnet' ? existing.options : aspnetDefaults,
		};
	}

	const choice = await ask(
		p.select({
			message: `${name}: ${describeApp(app)}`,
			options: [
				{ value: 'ok', label: 'Looks good' },
				{ value: 'customize', label: 'Customize' },
			],
		}),
	);
	if (choice === 'customize') {
		if (app.framework === 'wordpress') {
			app = { ...app, options: await customizeWordpress(app.options) };
		} else if (app.framework === 'angular') {
			app = { ...app, options: await customizeAngular(app.options) };
		} else if (app.framework === 'astro') {
			app = { ...app, options: await customizeAstro(app.options) };
		} else if (app.framework === 'react' || app.framework === 'next') {
			app = { ...app, options: await customizeReact(app.options) };
		} else {
			app = { ...app, options: await customizeAspnet(app.options) };
		}
	}
	return app;
}

async function askApps(): Promise<App[]> {
	const apps: App[] = [];
	for (;;) {
		apps.push(await askApp(apps));
		if (wordpressOf({ apps })) {
			return apps;
		}
		const hasBoth =
			apps.some((app) => app.kind === 'frontend') &&
			apps.some((app) => app.kind === 'backend');
		const more = await ask(p.confirm({ message: 'Add another app?', initialValue: !hasBoth }));
		if (!more) {
			return apps;
		}
	}
}

async function askDatabases(apps: App[], initial: Database[]): Promise<Database[]> {
	if (!apps.some((app) => app.kind === 'backend')) {
		return [];
	}
	const sql = await ask(
		p.select<SqlDatabase | 'none'>({
			message: 'Database',
			initialValue: sqlDatabaseOf(initial) ?? 'none',
			options: [
				{ value: 'postgres', label: 'PostgreSQL' },
				{
					value: 'sqlserver',
					label: 'SQL Server',
					hint: 'runs in Docker; slow under emulation on Apple silicon',
				},
				{ value: 'sqlite', label: 'SQLite', hint: 'a single file, nothing to run' },
				{ value: 'none', label: 'None' },
			],
		}),
	);
	const redis = await ask(
		p.confirm({
			message: 'Redis, for caching?',
			initialValue: initial.includes('redis'),
		}),
	);
	return [...(sql === 'none' ? [] : [sql]), ...(redis ? (['redis'] as const) : [])];
}

async function askAuth(apps: App[], initial: Auth): Promise<Auth> {
	if (!apps.some((app) => app.kind === 'backend')) {
		return 'none';
	}
	return ask(
		p.select<Auth>({
			message: 'Sign-in',
			initialValue: initial,
			options: [
				{ value: 'none', label: 'None' },
				{
					value: 'oidc',
					label: 'OpenID Connect',
					hint: 'Keycloak in Docker locally; Entra ID, Auth0, Zitadel… in production',
				},
				{ value: 'supabase', label: 'Supabase', hint: 'a hosted Supabase project' },
			],
		}),
	);
}

async function askPackageManager(apps: App[], initial: PackageManager): Promise<PackageManager> {
	if (!usesJs(apps)) {
		return initial;
	}
	return ask(
		p.select<PackageManager>({
			message: 'JavaScript package manager',
			initialValue: initial,
			options: [
				{
					value: 'pnpm',
					label: 'pnpm',
					hint: 'fast, strict about undeclared dependencies',
				},
				{ value: 'npm', label: 'npm', hint: 'comes with Node: nothing else to install' },
				{ value: 'yarn', label: 'Yarn', hint: 'Yarn 4, with a plain node_modules' },
				{ value: 'bun', label: 'Bun', hint: 'fastest installs; Node still runs the apps' },
			],
		}),
	);
}

export function usesJs(apps: App[]): boolean {
	return apps.some(
		(app) => app.kind === 'frontend' || (app.kind === 'site' && app.options.react),
	);
}

const extraLabels: Record<keyof Extras, { label: string; hint: string }> = {
	tests: { label: 'Tests', hint: 'API tests with a real database, unit tests, Playwright' },
	hooks: {
		label: 'Git hooks',
		hint: 'commit format, secrets and lint checks before each commit',
	},
	ci: { label: 'CI', hint: 'GitHub Actions on pull requests, weekly vulnerability check' },
	deploy: {
		label: 'Deploy',
		hint: 'staging and production on your servers, through a GitHub runner on each',
	},
	vscode: {
		label: 'Editor setup',
		hint: 'VS Code and Rider: extensions, debugging, run configs',
	},
	ai: { label: 'AI tooling', hint: 'AGENTS.md, skills from team-skills, hooks and MCP servers' },
};

async function askSkills(catalog: SkillsCatalog, initial: string[]): Promise<string[]> {
	const required = catalog.categories.filter((category) => category.required);
	const optional = catalog.categories.filter((category) => !category.required);
	return ask(
		p.multiselect<string>({
			message: `Skills for AI agents${required.length > 0 ? pc.dim(` (always: ${required.map((category) => category.id).join(', ')})`) : ''}`,
			initialValues: initial.filter((id) => optional.some((category) => category.id === id)),
			required: false,
			options: optional.map((category) => ({
				value: category.id,
				label: category.id,
				hint: category.label,
			})),
		}),
	);
}

/** Asks only with AI tooling chosen and a catalog to offer; otherwise there are no skills to install. */
async function askSkillsFor(env: FlowEnvironment, answers: Answers): Promise<Answers['skills']> {
	if (!answers.extras.ai || !env.skills) {
		return undefined;
	}
	const categories = await askSkills(
		env.skills,
		answers.skills?.categories ?? defaultSkillCategories(env.skills, answers),
	);
	return { repoUrl: env.skills.repoUrl, commit: env.skills.commit, categories };
}

async function askExtras(apps: App[], initial: Extras): Promise<Extras> {
	const wordpress = wordpressOf({ apps });
	// A WordPress site's behaviour lives mostly in plugins we don't write, so there's no test setup to start from.
	const keys = (Object.keys(extraLabels) as (keyof Extras)[]).filter(
		(key) => !(wordpress && key === 'tests'),
	);
	const chosen = await ask(
		p.multiselect<keyof Extras>({
			message: 'Extras',
			initialValues: keys.filter((key) => initial[key]),
			required: false,
			options: keys.map((key) => ({
				value: key,
				...extraLabels[key],
				...(wordpress && key === 'deploy'
					? { hint: 'staging and production on PHP hosting, copied over SSH' }
					: {}),
			})),
		}),
	);
	return Object.fromEntries(
		(Object.keys(extraLabels) as (keyof Extras)[]).map((key) => [key, chosen.includes(key)]),
	) as Extras;
}

/** SQLite is a file next to the API and Redis is only a cache, so only a database server can live elsewhere. */
function canBeManaged(answers: Answers): boolean {
	const sql = sqlDatabaseOf(answers.databases);
	return sql === 'postgres' || sql === 'sqlserver';
}

function describeDeploy(answers: Answers): string {
	const parts = answers.apps.map((app) =>
		app.kind === 'site'
			? `${app.name} on PHP hosting, over SSH`
			: app.kind === 'backend'
				? `${app.name} on your server`
				: `${app.name} on ${frontendHostLabels[frontendHost(answers, app)]}`,
	);
	if (sqlDatabaseOf(answers.databases)) {
		const where = canBeManaged(answers) ? answers.hosting.database : 'server';
		parts.push(`database ${databaseHostingLabels[where]}`);
	}
	return parts.join(' · ');
}

async function askHosting(answers: Answers, initial: Hosting): Promise<Hosting> {
	if (!deploys(answers)) {
		return initial;
	}
	const frontends: Hosting['frontends'] = {};
	for (const app of answers.apps) {
		if (app.kind !== 'frontend') {
			continue;
		}
		frontends[app.name] = await ask(
			p.select({
				message: `Where should ${appDir(app)}/ run in staging and production?`,
				initialValue: frontendHost(answers, app),
				options: [
					{
						value: 'server' as const,
						label: 'Your server',
						hint: answers.apps.some((other) => other.kind === 'backend')
							? 'next to the API'
							: 'through a GitHub runner on it',
					},
					{ value: 'vercel' as const, label: 'Vercel' },
					{ value: 'cloudflare' as const, label: 'Cloudflare', hint: 'Workers' },
				].filter((option) => frontendHostsFor(app).includes(option.value)),
			}),
		);
	}
	if (!canBeManaged(answers)) {
		return { ...initial, frontends };
	}
	const database = await ask(
		p.select({
			message: 'Staging and production database',
			initialValue: initial.database,
			options: [
				{
					value: 'server' as const,
					label: 'On the server',
					hint: 'in Docker next to the API, backed up nightly',
				},
				{
					value: 'managed' as const,
					label: 'Managed',
					hint: 'Neon, Supabase, Azure SQL…: you put its connection string in the secrets',
				},
			],
		}),
	);
	return { database, frontends };
}

async function askGitHub(
	env: FlowEnvironment,
	name: string,
	current: Answers['github'],
): Promise<Answers['github']> {
	// Settled before the questions (github.ts), where gh's login is checked and fixed.
	const owner = env.config.github?.owner;
	if (!owner) {
		p.log.info('GitHub: no repository this time. Push the project yourself whenever you like.');
		return { create: false, collaborators: [] };
	}
	const create = await ask(
		p.confirm({
			message: `Create the private repository ${pc.cyan(`${owner}/${name}`)} on GitHub?`,
			initialValue: current.create,
		}),
	);
	return { ...current, create, owner };
}

export async function askCollaborators(): Promise<string[]> {
	const value = await ask(
		p.text({
			message: 'GitHub users to invite to new repositories (comma-separated, asked once)',
			placeholder: 'friend-one, friend-two',
			defaultValue: '',
		}),
	);
	return value
		.split(',')
		.map((user) => user.trim())
		.filter(Boolean);
}

export async function askSecretsRepo(): Promise<string> {
	const value = await ask(
		p.text({
			message: 'Git URL of the team-secrets repository (asked once; empty for none)',
			placeholder: 'git@github.com:your-team/team-secrets.git',
			defaultValue: '',
		}),
	);
	return value.trim();
}

export function defaultAnswers(name: string, env: FlowEnvironment): Answers {
	const collaborators = [...(env.config.github?.collaborators ?? [])];
	if (env.ghUser && !collaborators.includes(env.ghUser)) {
		collaborators.push(env.ghUser);
	}
	return {
		name,
		content: 'example',
		apps: [
			{ kind: 'frontend', framework: 'angular', name: 'web', options: angularDefaults },
			{ kind: 'backend', framework: 'aspnet', name: 'api', options: aspnetDefaults },
		],
		databases: ['postgres'],
		auth: 'none',
		extras: { ...defaultExtras },
		hosting: { database: 'server', frontends: {} },
		packageManager: 'pnpm',
		branches: [...defaultBranches],
		github: {
			create: Boolean(env.config.github?.owner),
			owner: env.config.github?.owner,
			collaborators,
		},
		secrets: { repoUrl: env.config.secrets?.repoUrl || undefined },
	};
}

export function summary(answers: Answers): string {
	const extras = (Object.keys(answers.extras) as (keyof Extras)[])
		.filter((key) => answers.extras[key])
		.map((key) => extraLabels[key].label);
	const lines = [
		['Project', answers.name],
		['Start with', answers.content === 'example' ? 'An example' : 'Clean'],
		...answers.apps.map((app) => [`${appDir(app)}/`, describeApp(app)]),
		...(wordpressOf(answers)
			? [['Database', "MariaDB, WordPress's own"]]
			: [
					[
						'Database',
						answers.databases.length > 0
							? answers.databases.map((db) => databaseLabels[db]).join(' + ')
							: 'None',
					],
					['Sign-in', authLabels[answers.auth]],
				]),
		...(usesJs(answers.apps)
			? [['Packages', packageManagerLabels[answers.packageManager]]]
			: []),
		['Extras', extras.length > 0 ? extras.join(', ') : 'None'],
		...(answers.skills
			? [
					[
						'Skills',
						answers.skills.categories.join(', ') || 'Only the ones every project gets',
					],
				]
			: []),
		...(deploys(answers) ? [['Deploy', describeDeploy(answers)]] : []),
		['Branches', answers.branches.join(' → ')],
		[
			'GitHub',
			answers.github.create && answers.github.owner
				? `${answers.github.owner}/${answers.name} (private)${invitees(answers).length > 0 ? `, inviting ${invitees(answers).join(', ')}` : ''}`
				: 'Not now',
		],
		[
			'Secrets',
			!answers.secrets.repoUrl
				? 'No team-secrets repository: local passwords and settings are filled in by hand'
				: wordpressOf(answers) ||
					  sqlDatabaseOf(answers.databases) === 'postgres' ||
					  sqlDatabaseOf(answers.databases) === 'sqlserver' ||
					  answers.databases.includes('redis')
					? 'Dev secrets (random passwords) go to team-secrets'
					: 'Each app gets an entry in team-secrets',
		],
	];
	const width = Math.max(...lines.map(([label]) => label!.length));
	return lines.map(([label, value]) => `${pc.dim(label!.padEnd(width))}  ${value}`).join('\n');
}

export async function runFlow(env: FlowEnvironment): Promise<Answers> {
	const name = await askName(env, env.initialName);
	const answers = defaultAnswers(name, env);
	answers.content = await askContent(answers.content);
	answers.apps = await askApps();
	answers.databases = await askDatabases(answers.apps, answers.databases);
	answers.auth = await askAuth(answers.apps, answers.auth);
	answers.packageManager = await askPackageManager(answers.apps, answers.packageManager);
	answers.extras = await askExtras(answers.apps, answers.extras);
	answers.skills = await askSkillsFor(env, answers);
	answers.hosting = await askHosting(answers, answers.hosting);
	answers.github = await askGitHub(env, answers.name, answers.github);

	for (;;) {
		p.note(summary(answers), 'Summary');
		const choice = await ask(
			p.select({
				message: 'Create it?',
				options: [
					{ value: 'yes', label: 'Yes' },
					{ value: 'edit', label: 'Edit something' },
					{ value: 'cancel', label: 'Cancel' },
				],
			}),
		);
		if (choice === 'yes') {
			return answers;
		}
		if (choice === 'cancel') {
			throw new Cancelled();
		}
		await edit(env, answers);
	}
}

async function edit(env: FlowEnvironment, answers: Answers): Promise<void> {
	const section = await ask(
		p.select({
			message: 'What do you want to change?',
			options: [
				{ value: 'name', label: 'Project name' },
				{ value: 'content', label: 'Start with' },
				...answers.apps.map((app, index) => ({
					value: `app:${index}`,
					label: `App ${appDir(app)}/`,
				})),
				...(wordpressOf(answers)
					? []
					: [
							{ value: 'add', label: 'Add an app' },
							...(answers.apps.length > 1
								? [{ value: 'remove', label: 'Remove an app' }]
								: []),
							{ value: 'databases', label: 'Databases' },
							{ value: 'auth', label: 'Sign-in' },
						]),
				...(usesJs(answers.apps)
					? [{ value: 'packageManager', label: 'Package manager' }]
					: []),
				{ value: 'extras', label: 'Extras' },
				...(answers.skills ? [{ value: 'skills', label: 'Skills for AI agents' }] : []),
				{ value: 'github', label: 'GitHub' },
			],
		}),
	);
	if (section === 'name') {
		answers.name = await askName(env, answers.name);
	} else if (section === 'content') {
		answers.content = await askContent(answers.content);
	} else if (section.startsWith('app:')) {
		const index = Number(section.slice(4));
		answers.apps[index] = await askApp(answers.apps, answers.apps[index]);
	} else if (section === 'add') {
		answers.apps.push(await askApp(answers.apps));
	} else if (section === 'remove') {
		const name = await ask(
			p.select({
				message: 'Remove which app?',
				options: answers.apps.map((app) => ({ value: app.name, label: app.name })),
			}),
		);
		answers.apps = answers.apps.filter((app) => app.name !== name);
	} else if (section === 'databases') {
		answers.databases = await askDatabases(answers.apps, answers.databases);
	} else if (section === 'auth') {
		answers.auth = await askAuth(answers.apps, answers.auth);
	} else if (section === 'packageManager') {
		answers.packageManager = await askPackageManager(answers.apps, answers.packageManager);
	} else if (section === 'extras') {
		answers.extras = await askExtras(answers.apps, answers.extras);
		answers.skills = answers.extras.ai
			? (answers.skills ?? (await askSkillsFor(env, answers)))
			: undefined;
		answers.hosting = await askHosting(answers, answers.hosting);
	} else if (section === 'skills') {
		answers.skills = await askSkillsFor(env, answers);
	} else if (section === 'github') {
		answers.github = await askGitHub(env, answers.name, answers.github);
	}
	if (!answers.apps.some((app) => app.kind === 'backend')) {
		answers.databases = [];
	}
}

/** The owner already has the repository, so it is never invited (the same rule as in execute.ts). */
function invitees(answers: Answers): string[] {
	const owner = answers.github.owner?.toLowerCase();
	return answers.github.collaborators.filter((user) => user.toLowerCase() !== owner);
}
