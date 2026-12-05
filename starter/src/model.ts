export type Content = 'example' | 'clean';

export type AngularOptions = {
	styling: 'tailwind' | 'css' | 'scss';
	// Spartan UI is built on Tailwind, so it's only offered with Tailwind.
	uiLibrary: 'spartan' | 'none';
	rendering: 'spa';
	i18n: 'none';
};

// shadcn/ui is built on Tailwind, so it's only offered with Tailwind.
export type ReactOptions = {
	styling: 'tailwind' | 'css';
	uiLibrary: 'shadcn' | 'none';
};

export type AspnetOptions = {
	apiStyle: 'controllers' | 'minimal';
	apiUi: 'scalar' | 'swagger';
};

export type AngularApp = {
	kind: 'frontend';
	framework: 'angular';
	name: string;
	options: AngularOptions;
};

export type ReactApp = {
	kind: 'frontend';
	framework: 'react';
	name: string;
	options: ReactOptions;
};

export type NextApp = {
	kind: 'frontend';
	framework: 'next';
	name: string;
	options: ReactOptions;
};

// Astro sites get their content from a CMS rather than the API. daisyUI is Tailwind-based, like shadcn/ui for React.
export type AstroOptions = {
	styling: 'tailwind' | 'css';
	uiLibrary: 'daisyui' | 'none';
	cms: 'sveltia' | 'pages' | 'sanity' | 'none';
};

export type AstroApp = {
	kind: 'frontend';
	framework: 'astro';
	name: string;
	options: AstroOptions;
};

export type FrontendApp = AngularApp | ReactApp | NextApp | AstroApp;

export type AspnetApp = {
	kind: 'backend';
	framework: 'aspnet';
	name: string;
	options: AspnetOptions;
};

export type WordpressFeature =
	| 'payments'
	| 'shipping'
	| 'invoices'
	| 'omnibus'
	| 'cookies'
	| 'seo'
	| 'forms'
	| 'analytics'
	| 'english';

export type WordpressOptions = {
	/** WooCommerce, and the shop features with it. */
	shop: boolean;
	features: WordpressFeature[];
	/** React in our plugin, built with WordPress's own tooling, for interactive parts like a product configurator. */
	react: boolean;
	/** The theme our child theme builds on: its wordpress.org slug, or the folder a bought theme's zip unpacks to. */
	parentTheme: string;
	/** Where a bought parent theme is downloaded from; unset for one from wordpress.org. */
	parentThemeFrom?: string;
};

// WordPress renders the pages itself, so a WordPress project is that one app.
export type WordpressApp = {
	kind: 'site';
	framework: 'wordpress';
	name: string;
	options: WordpressOptions;
};

export type App = FrontendApp | AspnetApp | WordpressApp;

export function wordpressOf(answers: { apps: App[] }): WordpressApp | undefined {
	return answers.apps.find((app): app is WordpressApp => app.kind === 'site');
}

/** Where an app lives in the generated repository. */
export function appDir(app: { name: string }): string {
	return `apps/${app.name}`;
}
export type FrameworkId = App['framework'];
export type AppKind = App['kind'];

// One SQL database at most, which Entity Framework talks to; Redis can sit next to any of them.
export type SqlDatabase = 'postgres' | 'sqlserver' | 'sqlite';
export type Database = SqlDatabase | 'redis';

export const sqlDatabases: readonly SqlDatabase[] = ['postgres', 'sqlserver', 'sqlite'];

export const databaseLabels: Record<Database, string> = {
	postgres: 'PostgreSQL',
	sqlserver: 'SQL Server',
	sqlite: 'SQLite',
	redis: 'Redis',
};

export function sqlDatabaseOf(databases: readonly Database[]): SqlDatabase | undefined {
	return sqlDatabases.find((db) => databases.includes(db));
}

// OIDC develops against Keycloak in Docker and runs against any provider; Supabase uses a hosted project.
export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun';

export const packageManagerLabels: Record<PackageManager, string> = {
	pnpm: 'pnpm',
	npm: 'npm',
	yarn: 'Yarn',
	bun: 'Bun',
};

export type Auth = 'none' | 'oidc' | 'supabase';

export const authLabels: Record<Auth, string> = {
	none: 'None',
	oidc: 'OpenID Connect (Keycloak locally)',
	supabase: 'Supabase',
};

export type Extras = {
	tests: boolean;
	hooks: boolean;
	ci: boolean;
	deploy: boolean;
	vscode: boolean;
	ai: boolean;
};

/** Where a frontend's staging and production run. */
export type FrontendHost = 'server' | 'vercel' | 'cloudflare';

export const frontendHostLabels: Record<FrontendHost, string> = {
	server: 'your server',
	vercel: 'Vercel',
	cloudflare: 'Cloudflare',
};

/** Where staging and production run. The API always runs on the team's own servers. */
export type Hosting = {
	// On the server, the database runs in Docker next to the API; managed means a connection string in the secrets.
	database: 'server' | 'managed';
	/** By app name; a frontend that isn't listed runs on the server. */
	frontends: Record<string, FrontendHost>;
};

export const databaseHostingLabels: Record<Hosting['database'], string> = {
	server: 'on the server',
	managed: 'managed',
};

export type Answers = {
	name: string;
	content: Content;
	apps: App[];
	databases: Database[];
	auth: Auth;
	extras: Extras;
	hosting: Hosting;
	packageManager: PackageManager;
	branches: string[];
	github: {
		create: boolean;
		owner?: string;
		collaborators: string[];
	};
	secrets: {
		repoUrl?: string;
	};
	/** The agent skills geek installs from team-skills; undefined without AI tooling or a team-skills repository. */
	skills?: {
		repoUrl: string;
		commit: string;
		/** Category ids from the catalog; required ones are installed whether listed or not. */
		categories: string[];
	};
};

export type SkillCategory = {
	id: string;
	label: string;
	required?: boolean;
	/** Kinds of project the category is ticked for by default (see skillTags). */
	for?: string[];
};

/** team-skills' catalog at the commit new projects start from. */
export type SkillsCatalog = { repoUrl: string; commit: string; categories: SkillCategory[] };

/** What a catalog's `for` can match: each frontend framework, frontend, aspnet, database, e2e, wordpress and woocommerce. */
export function skillTags(answers: Answers): Set<string> {
	const tags = new Set<string>();
	const frontends = answers.apps.filter((app): app is FrontendApp => app.kind === 'frontend');
	const backend = answers.apps.some((app) => app.kind === 'backend');
	for (const app of frontends) {
		tags.add(app.framework);
		tags.add('frontend');
	}
	if (backend) {
		tags.add('aspnet');
		if (sqlDatabaseOf(answers.databases)) {
			tags.add('database');
		}
	}
	if (answers.extras.tests && frontends.length > 0) {
		tags.add('e2e');
	}
	const wordpress = wordpressOf(answers);
	if (wordpress) {
		tags.add('wordpress');
		if (wordpress.options.shop) {
			tags.add('woocommerce');
		}
		// Not react: those skills are for a React app; WordPress's own block skill covers blocks.
	}
	return tags;
}

export function defaultSkillCategories(catalog: SkillsCatalog, answers: Answers): string[] {
	const tags = skillTags(answers);
	return catalog.categories
		.filter(
			(category) => !category.required && (category.for ?? []).some((tag) => tags.has(tag)),
		)
		.map((category) => category.id);
}

export const defaultBranches = ['dev', 'staging', 'production'];

export const defaultExtras: Extras = {
	tests: true,
	hooks: true,
	ci: true,
	deploy: true,
	vscode: true,
	ai: true,
};

export function deploys(answers: Answers): boolean {
	return answers.extras.deploy && answers.apps.length > 0;
}

/** Next.js runs a Node server, which Cloudflare runs only through an adapter the app would have to be built around. */
export function frontendHostsFor(app: FrontendApp): FrontendHost[] {
	return app.framework === 'next' ? ['server', 'vercel'] : ['server', 'vercel', 'cloudflare'];
}

export function frontendHost(answers: Answers, app: FrontendApp): FrontendHost {
	return answers.hosting.frontends[app.name] ?? 'server';
}
