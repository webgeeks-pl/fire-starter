import { randomBytes } from 'node:crypto';
import { type Answers, sqlDatabaseOf } from './model.ts';
import { toSnakeCase } from './naming.ts';

// Hex only: it survives every quoting context (connection strings, .env, YAML) without escaping.
function randomPassword(): string {
	return randomBytes(18).toString('hex');
}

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
	if (Object.keys(compose).length > 0) {
		seeds['compose'] = compose;
	}

	for (const app of answers.apps) {
		if (app.kind === 'backend') {
			seeds[app.name] =
				Object.keys(connectionStrings).length > 0
					? { ConnectionStrings: connectionStrings }
					: {};
		} else {
			// Next.js and Astro settings are environment variables; their .env.example holds the local defaults.
			seeds[app.name] =
				app.framework === 'next' || app.framework === 'astro'
					? {}
					: { environment: 'development' };
		}
	}
	return seeds;
}
