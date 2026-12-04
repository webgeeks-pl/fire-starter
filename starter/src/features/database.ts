import type { Context } from '../context.ts';
import { images } from '../versions.ts';

export function database(ctx: Context): void {
	// WordPress's database comes with the site (wordpress.ts).
	if (!ctx.hasCompose || ctx.wordpress) {
		return;
	}
	const { project } = ctx;
	const snake = ctx.vars['projectSnake']!;
	const services: string[] = [];
	const volumes: string[] = [];
	const env: string[] = [];

	if (ctx.sql === 'postgres') {
		services.push(`  db:
    image: ${images.postgres}
    restart: unless-stopped
    environment:
      POSTGRES_USER: \${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?Run just secrets-sync to create .env}
      POSTGRES_DB: \${POSTGRES_DB:-${snake}}
    ports:
      # Localhost only, so the dev database isn't reachable from your network.
      - "127.0.0.1:\${POSTGRES_PORT:-5432}:5432"
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $\${POSTGRES_USER} -d $\${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 10`);
		volumes.push('  pgdata:');
		env.push(
			'POSTGRES_USER=postgres',
			'POSTGRES_PASSWORD=',
			`POSTGRES_DB=${snake}`,
			'POSTGRES_PORT=5432',
		);
	}
	if (ctx.sql === 'sqlserver') {
		services.push(`  db:
    image: ${images.sqlserver}
    # SQL Server only ships for x86-64; Docker emulates it on Apple silicon.
    platform: linux/amd64
    restart: unless-stopped
    environment:
      ACCEPT_EULA: "Y"
      MSSQL_PID: Developer
      MSSQL_SA_PASSWORD: \${MSSQL_SA_PASSWORD:?Run just secrets-sync to create .env}
    ports:
      # Localhost only, so the dev database isn't reachable from your network.
      - "127.0.0.1:\${MSSQL_PORT:-1433}:1433"
    volumes:
      - mssqldata:/var/opt/mssql
    healthcheck:
      test: ["CMD-SHELL", "/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P \\"$\${MSSQL_SA_PASSWORD}\\" -Q 'SELECT 1' -b -o /dev/null"]
      interval: 5s
      timeout: 5s
      retries: 20
      # The first start sets up system databases, which takes a while (longer under emulation).
      start_period: 60s`);
		volumes.push('  mssqldata:');
		env.push('MSSQL_SA_PASSWORD=', 'MSSQL_PORT=1433');
	}
	if (ctx.hasRedis) {
		services.push(`  redis:
    image: ${images.redis}
    restart: unless-stopped
    environment:
      REDIS_PASSWORD: \${REDIS_PASSWORD:?Run just secrets-sync to create .env}
    # A cache: no volume, so restarting it starts empty.
    command: ["sh", "-c", "exec redis-server --requirepass \\"$$REDIS_PASSWORD\\""]
    ports:
      - "127.0.0.1:\${REDIS_PORT:-6379}:6379"
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -a \\"$$REDIS_PASSWORD\\" --no-auth-warning ping | grep -q PONG"]
      interval: 5s
      timeout: 3s
      retries: 10`);
		env.push('REDIS_PASSWORD=', 'REDIS_PORT=6379');
	}

	if (ctx.auth === 'oidc') {
		services.push(`  keycloak:
    image: ${images.keycloak}
    # start-dev: plain http and an in-container database, fine for local sign-in and nothing else.
    command: ["start-dev", "--import-realm"]
    restart: unless-stopped
    environment:
      KC_BOOTSTRAP_ADMIN_USERNAME: admin
      KC_BOOTSTRAP_ADMIN_PASSWORD: \${KEYCLOAK_ADMIN_PASSWORD:?Run just secrets-sync to create .env}
      KC_HEALTH_ENABLED: "true"
    ports:
      - "127.0.0.1:\${KEYCLOAK_PORT:-8080}:8080"
    volumes:
      # Imported on first start only; after changing it, run just db-reset.
      - ./keycloak:/opt/keycloak/data/import:ro
    healthcheck:
      # The image has no curl, so bash asks the management port directly.
      test: ["CMD-SHELL", "exec 3<>/dev/tcp/localhost/9000 && printf 'GET /health/ready HTTP/1.1\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n' >&3 && grep -q UP <&3"]
      interval: 5s
      timeout: 5s
      retries: 30
      start_period: 30s`);
		env.push('KEYCLOAK_ADMIN_PASSWORD=', 'KEYCLOAK_PORT=8080');
		project.addFile(
			'keycloak/realm.json',
			`${JSON.stringify(keycloakRealm(ctx), null, '\t')}\n`,
		);
		project.addRecipe({
			group: 'db',
			name: 'keycloak',
			doc: 'Open the Keycloak admin console (user admin, password in .env)',
			lines: [
				'@echo "http://localhost:8080/admin  (user admin, password: KEYCLOAK_ADMIN_PASSWORD in .env)"',
			],
		});
	}

	project.addFile(
		'compose.yaml',
		`# Local development only. Production databases are set up separately.
services:
${services.join('\n\n')}
${volumes.length > 0 ? `\nvolumes:\n${volumes.join('\n')}\n` : ''}`,
	);
	project.addFile(
		'.env.example',
		`# Filled in by \`just secrets-sync\`. Lists the keys docker compose expects.
${env.join('\n')}
`,
	);

	const recipes = [
		{
			name: 'db-up',
			doc: "Start the local services and wait until they're healthy",
			lines: ['docker compose up -d --wait'],
		},
		{
			name: 'db-down',
			doc: 'Stop the local services, keeping their data',
			lines: ['docker compose down'],
		},
	];
	if (ctx.sql === 'postgres') {
		recipes.push({
			name: 'db-shell',
			doc: 'Open psql in the database',
			lines: [`docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`],
		});
	}
	if (ctx.sql === 'sqlserver') {
		recipes.push({
			name: 'db-shell',
			doc: 'Open sqlcmd in the database',
			lines: [
				`docker compose exec db sh -c '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -d ${snake}'`,
			],
		});
	}
	if (ctx.hasRedis) {
		recipes.push({
			name: 'redis-shell',
			doc: 'Open redis-cli in Redis',
			lines: [
				`docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning'`,
			],
		});
	}
	recipes.push({
		name: 'db-logs',
		doc: 'Follow the logs of the local services',
		lines: ['docker compose logs -f'],
	});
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

/** A dev-only realm: one client for the frontends, an audience for the API, and two users to sign in with. */
function keycloakRealm(ctx: Context): Record<string, unknown> {
	const name = ctx.answers.name;
	const origins = ctx.frontends.map((app) => `http://localhost:${ctx.ports.get(app.name)}`);
	const user = (username: string, first: string) => ({
		username,
		enabled: true,
		email: `${username}@example.com`,
		emailVerified: true,
		firstName: first,
		lastName: 'Dev',
		credentials: [{ type: 'password', value: username, temporary: false }],
	});
	return {
		realm: name,
		enabled: true,
		// Access tokens last 15 minutes; the frontends renew them with refresh tokens.
		accessTokenLifespan: 900,
		clients: [
			{
				clientId: `${name}-web`,
				name: `${name} frontends`,
				enabled: true,
				publicClient: true,
				standardFlowEnabled: true,
				directAccessGrantsEnabled: false,
				redirectUris: origins.map((origin) => `${origin}/*`),
				webOrigins: origins,
				attributes: {
					'pkce.code.challenge.method': 'S256',
					'post.logout.redirect.uris': origins.map((origin) => `${origin}/*`).join('##'),
				},
				protocolMappers: [
					{
						name: 'api audience',
						protocol: 'openid-connect',
						protocolMapper: 'oidc-audience-mapper',
						config: {
							'included.custom.audience': `${name}-api`,
							'access.token.claim': 'true',
							'id.token.claim': 'false',
						},
					},
				],
			},
		],
		users: [user('alice', 'Alice'), user('bob', 'Bob')],
	};
}
