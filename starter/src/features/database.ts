import type { Context } from '../context.ts';
import { images } from '../versions.ts';

export function database(ctx: Context): void {
	if (!ctx.hasDatabase) {
		return;
	}
	const { project, vars } = ctx;

	project.addFile(
		'compose.yaml',
		`# Local development only. Production databases are set up separately.
services:
  db:
    image: ${images.postgres}
    restart: unless-stopped
    environment:
      POSTGRES_USER: \${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?Run just secrets-sync to create .env}
      POSTGRES_DB: \${POSTGRES_DB:-${vars['projectSnake']}}
    ports:
      # Localhost only, so the dev database isn't reachable from your network.
      - "127.0.0.1:\${POSTGRES_PORT:-5432}:5432"
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $\${POSTGRES_USER} -d $\${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata:
`,
	);

	project.addFile(
		'.env.example',
		`# Filled in by \`just secrets-sync\`. Lists the keys docker compose expects.
POSTGRES_USER=postgres
POSTGRES_PASSWORD=
POSTGRES_DB=${vars['projectSnake']}
POSTGRES_PORT=5432
`,
	);

	const recipes = [
		{
			name: 'db-up',
			doc: "Start the database and wait until it's healthy",
			lines: ['docker compose up -d --wait'],
		},
		{
			name: 'db-down',
			doc: 'Stop the database, keeping its data',
			lines: ['docker compose down'],
		},
		{
			name: 'db-shell',
			doc: 'Open psql in the database',
			lines: [`docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`],
		},
		{ name: 'db-logs', doc: 'Follow the database logs', lines: ['docker compose logs -f db'] },
	];
	for (const recipe of recipes) {
		project.addRecipe({ group: 'db', ...recipe });
	}
	project.addRecipe({
		group: 'db',
		name: 'db-reset',
		doc: 'Delete all local data and start fresh',
		confirm: 'This deletes ALL local database data. Continue? [y/N]',
		lines: ['docker compose down -v', 'docker compose up -d --wait'],
	});
}
