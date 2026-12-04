import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	appDir,
	type Answers,
	type AspnetApp,
	type FrontendApp,
	type SqlDatabase,
	sqlDatabaseOf,
	type WordpressApp,
	wordpressOf,
} from './model.ts';
import { toPascalCase, toSnakeCase } from './naming.ts';
import { packageManager, type Pm } from './package-manager.ts';
import { Project, type Vars } from './project.ts';

// Resolves the same way from src/ (development) and dist/ (published package).
export const templatesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates');

export type Context = {
	answers: Answers;
	project: Project;
	vars: Vars;
	frontends: FrontendApp[];
	backends: AspnetApp[];
	/** A WordPress project has only this app. */
	wordpress: WordpressApp | undefined;
	hasJs: boolean;
	hasCsharp: boolean;
	/** Whether there's a SQL database, reached through Entity Framework. */
	hasDatabase: boolean;
	sql: SqlDatabase | undefined;
	hasRedis: boolean;
	auth: Answers['auth'];
	/** Whether anything runs in Docker for local development (SQLite is a file, so it doesn't). */
	hasCompose: boolean;
	contract: boolean;
	/** The JavaScript package manager: every install, script and tool runs through it. */
	pm: Pm;
	ports: Map<string, number>;
	csharp: {
		solution: string;
		projectName: (app: AspnetApp) => string;
		projectDir: (app: AspnetApp) => string;
		testsName: (app: AspnetApp) => string;
		testsDir: (app: AspnetApp) => string;
	};
	template: (name: string) => string;
};

export function createContext(answers: Answers): Context {
	const frontends = answers.apps.filter((app): app is FrontendApp => app.kind === 'frontend');
	const backends = answers.apps.filter((app): app is AspnetApp => app.kind === 'backend');
	const pascal = toPascalCase(answers.name);

	const ports = new Map<string, number>();
	backends.forEach((app, index) => ports.set(app.name, 5100 + index));
	frontends.forEach((app, index) => ports.set(app.name, 4200 + index));

	const projectName = (app: AspnetApp) => `${pascal}.${toPascalCase(app.name)}`;
	const hasCsharp = backends.length > 0;
	const sql = sqlDatabaseOf(answers.databases);
	const hasRedis = answers.databases.includes('redis');
	const wordpress = wordpressOf(answers);
	if (wordpress) {
		ports.set(wordpress.name, 8080);
	}

	return {
		answers,
		project: new Project(),
		vars: {
			projectName: answers.name,
			projectPascal: pascal,
			projectSnake: toSnakeCase(answers.name),
		},
		frontends,
		backends,
		wordpress,
		hasJs: frontends.length > 0 || Boolean(wordpress?.options.react),
		hasCsharp,
		hasDatabase: sql !== undefined,
		sql,
		hasRedis,
		auth: hasCsharp ? answers.auth : 'none',
		hasCompose:
			Boolean(wordpress) ||
			hasRedis ||
			sql === 'postgres' ||
			sql === 'sqlserver' ||
			(hasCsharp && answers.auth === 'oidc'),
		pm: packageManager(answers.packageManager),
		// Astro sites get content from a CMS, not the API, so they alone don't need the contract.
		contract: hasCsharp && frontends.some((app) => app.framework !== 'astro'),
		ports,
		csharp: {
			solution: `${pascal}.slnx`,
			projectName,
			projectDir: (app) => `${appDir(app)}/src/${projectName(app)}`,
			testsName: (app) => `${projectName(app)}.Tests`,
			testsDir: (app) => `${appDir(app)}/tests/${projectName(app)}.Tests`,
		},
		template: (name) => join(templatesDir, name),
	};
}
