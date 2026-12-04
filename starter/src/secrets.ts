import { randomBytes } from 'node:crypto';
import { spaAuthConfig } from './auth.ts';
import { type Answers, sqlDatabaseOf, wordpressOf } from './model.ts';
import { deploySecretKeys } from './features/wordpress-deploy.ts';
import { toSnakeCase } from './naming.ts';

// Hex only: it survives every quoting context (connection strings, .env, YAML) without escaping.
function randomPassword(): string {
	return randomBytes(18).toString('hex');
}

// The rest of a Next.js app's settings have working local defaults in its .env.example.
function nextSecrets(answers: Answers, hasBackend: boolean): Record<string, unknown> {
	if (!hasBackend) {
		return {};
	}
	if (answers.auth === 'oidc') {
		return { SESSION_SECRET: randomPassword() };
	}
	if (answers.auth === 'supabase') {
		// Filled in once the Supabase project exists (docs/auth.md).
		return { SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '' };
	}
	return {};
}

/** geek's target type for secrets only deploys use: pushed to GitHub, never synced onto machines. */
export const DEPLOY_TARGET = 'deploy';

/** First dev secrets for a new project, per team-secrets target. Random, so no two projects share a password. */
// Same shape as appsettings.json, so a value moves between the two without renaming.
export function seedSecrets(answers: Answers): Record<string, Record<string, unknown>> {
	const seeds: Record<string, Record<string, unknown>> = {};
	const database = toSnakeCase(answers.name);
	const sql = sqlDatabaseOf(answers.databases);
	const compose: Record<string, string> = {};
	const connectionStrings: Record<string, string> = {};

	if (sql === 'postgres') {
		const password = randomPassword();
		Object.assign(compose, {
			POSTGRES_USER: 'postgres',
			POSTGRES_PASSWORD: password,
			POSTGRES_DB: database,
		});
		connectionStrings['Default'] =
			`Host=localhost;Port=5432;Database=${database};Username=postgres;Password=${password}`;
	}
	if (sql === 'sqlserver') {
		// SQL Server rejects passwords without three kinds of character; hex alone has only two.
		const password = `${randomPassword()}Aa`;
		compose['MSSQL_SA_PASSWORD'] = password;
		connectionStrings['Default'] =
			`Server=localhost,1433;Database=${database};User Id=sa;Password=${password};TrustServerCertificate=True`;
	}
	if (sql === 'sqlite') {
		// Relative to the API project, where dotnet run starts; *.db is gitignored.
		connectionStrings['Default'] = `Data Source=${database}.db`;
	}
	if (answers.databases.includes('redis')) {
		const password = randomPassword();
		compose['REDIS_PASSWORD'] = password;
		connectionStrings['Redis'] = `localhost:6379,password=${password}`;
	}
	const hasBackend = answers.apps.some((app) => app.kind === 'backend');
	if (answers.auth === 'oidc' && hasBackend) {
		compose['KEYCLOAK_ADMIN_PASSWORD'] = randomPassword();
	}
	const wordpress = wordpressOf(answers);
	if (wordpress) {
		// The database's two names for one password: MariaDB creates the user with it, WordPress logs in with it.
		const password = randomPassword();
		Object.assign(compose, {
			MARIADB_PASSWORD: password,
			MARIADB_ROOT_PASSWORD: randomPassword(),
			WORDPRESS_DB_PASSWORD: password,
			WP_ADMIN_PASSWORD: randomPassword(),
		});
	}
	if (Object.keys(compose).length > 0) {
		seeds['compose'] = compose;
	}

	for (const app of answers.apps) {
		if (app.kind === 'site') {
			// Only the keys: they become each environment's file, where geek makes its SSH key (docs/deploy.md).
			if (answers.extras.deploy) {
				seeds[app.name] = Object.fromEntries(deploySecretKeys.map((key) => [key, '']));
			}
		} else if (app.kind === 'backend') {
			seeds[app.name] = {
				...(Object.keys(connectionStrings).length > 0
					? { ConnectionStrings: connectionStrings }
					: {}),
				// Filled in once the Supabase project exists (docs/auth.md); until then the API turns sign-in away.
				...(answers.auth === 'supabase' ? { Supabase: { Url: '' } } : {}),
			};
		} else {
			// Next.js and Astro settings are environment variables; their .env.example holds the local defaults.
			seeds[app.name] =
				app.framework === 'astro'
					? {}
					: app.framework === 'next'
						? nextSecrets(answers, hasBackend)
						: { environment: 'development', ...spaAuthConfig(answers) };
		}
	}
	return seeds;
}
