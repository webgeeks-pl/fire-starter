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

export type App = FrontendApp | AspnetApp;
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

/** Where staging and production run. The API always runs on the team's own servers. */
export type Hosting = {
	// On the server, the database runs in Docker next to the API; managed means a connection string in the secrets.
	database: 'server' | 'managed';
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
};

export const defaultBranches = ['dev', 'staging', 'production'];

export const defaultExtras: Extras = {
	tests: true,
	hooks: true,
	ci: true,
	deploy: true,
	vscode: true,
	ai: true,
};

/** Deploying needs something to run on the servers: for now, the API. */
export function deploys(answers: Answers): boolean {
	return answers.extras.deploy && answers.apps.some((app) => app.kind === 'backend');
}
