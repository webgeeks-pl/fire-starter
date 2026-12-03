import { randomBytes } from 'node:crypto';
import type { Answers } from './model.ts';
import { toSnakeCase } from './naming.ts';

/** First dev secrets for a new project, per team-secrets target. Random, so no two projects share a password. */
// Same shape as appsettings.json, so a value moves between the two without renaming.
export function seedSecrets(answers: Answers): Record<string, Record<string, unknown>> {
	const seeds: Record<string, Record<string, unknown>> = {};
	const database = toSnakeCase(answers.name);
	// Hex only: it survives every quoting context (connection strings, .env, YAML) without escaping.
	const password = randomBytes(18).toString('hex');

	if (answers.databases.includes('postgres')) {
		seeds['compose'] = {
			POSTGRES_USER: 'postgres',
			POSTGRES_PASSWORD: password,
			POSTGRES_DB: database,
		};
	}
	for (const app of answers.apps) {
		if (app.kind === 'backend') {
			seeds[app.name] =
				answers.databases.length > 0
					? {
							ConnectionStrings: {
								Default: `Host=localhost;Port=5432;Database=${database};Username=postgres;Password=${password}`,
							},
						}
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
