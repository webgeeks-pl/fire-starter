import type { Context } from '../context.ts';
import { type AspnetApp, deploys } from '../model.ts';
import { images } from '../versions.ts';
import { actions } from './ci.ts';

/** The branches that deploy: every one after the first, which is where work comes together. */
export function deployBranches(ctx: Context): string[] {
	return ctx.answers.branches.slice(1);
}

/** Whether the database runs in Docker next to the API. SQLite always does: it's a file. */
export function databaseOnServer(ctx: Context): boolean {
	return ctx.sql === 'sqlite' || ctx.answers.hosting.database === 'server';
}

/** The label of the GitHub runner on an environment's server. */
export function runnerLabel(ctx: Context, environment: string): string {
	return `${ctx.answers.name}-${environment}`;
}

export function deploy(ctx: Context): void {
	if (!deploys(ctx.answers)) {
		return;
	}
	const api = ctx.backends[0]!;
	const { project } = ctx;
	project.addFile(`${api.name}/Dockerfile`, dockerfile(ctx, api));
	project.addFile('.dockerignore', dockerignore());
	project.addFile('deploy/compose.yaml', compose(ctx, api));
	project.addFile('deploy/proxy/compose.yaml', proxyCompose());
	project.addFile('.github/workflows/deploy.yml', workflow(ctx, api));
}

function dockerfile(ctx: Context, api: AspnetApp): string {
	const name = ctx.csharp.projectName(api);
	const dir = ctx.csharp.projectDir(api);
	const db = ctx.hasDatabase;
	const sqlite = ctx.sql === 'sqlite';
	return `# Built from the repository root (deploy/compose.yaml sets the context), for global.json and Directory.Build.props.
FROM ${images.dotnetSdk} AS build
WORKDIR /src
COPY global.json Directory.Build.props ./
${db ? 'COPY .config/dotnet-tools.json .config/\nRUN dotnet tool restore\n' : ''}# Packages first: they change less often than code, so this layer usually comes from the cache.
COPY ${dir}/${name}.csproj ${dir}/
RUN dotnet restore ${dir}
COPY ${dir}/ ${dir}/
RUN dotnet publish ${dir} --configuration Release --no-restore --output /app
${
	db
		? `# Migrations run as their own step before the API starts (deploy/compose.yaml), never on startup.
RUN dotnet ef migrations bundle --project ${dir} --configuration Release --output /app/migrate
`
		: ''
}${sqlite ? '# The SQLite file lives in a volume here, owned by the user the API runs as.\nRUN mkdir /data\n' : ''}
# Chiseled: no shell or package manager, so very little to attack. "extra" adds the time zone and culture data
# that a regular .NET install has.
FROM ${images.dotnetRuntime}
WORKDIR /app
COPY --from=build /app .
${sqlite ? 'COPY --from=build --chown=app:app /data /data\n' : ''}EXPOSE 8080
ENTRYPOINT ["dotnet", "${name}.dll"]
`;
}

function dockerignore(): string {
	return `# Only source goes into images: build output, packages and local secrets are made or fetched inside.
.git
**/bin/
**/obj/
**/node_modules/
**/.env
**/.env.*
**/*.db
**/*.db-*
`;
}

/** Environment variables that point the API at the services next to it. Passwords come from the workflow. */
function serverConnections(ctx: Context): string[] {
	const snake = ctx.vars['projectSnake']!;
	const lines: string[] = [];
	if (databaseOnServer(ctx)) {
		if (ctx.sql === 'postgres') {
			// The runtime image has no Kerberos, and Npgsql logs an error each time it looks for it.
			lines.push(
				`ConnectionStrings__Default: Host=db;Database=${snake};Username=postgres;Password=\${POSTGRES_PASSWORD:?};GSS Encryption Mode=Disable`,
			);
		}
		if (ctx.sql === 'sqlserver') {
			lines.push(
				`ConnectionStrings__Default: Server=db,1433;Database=${snake};User Id=sa;Password=\${MSSQL_SA_PASSWORD:?};TrustServerCertificate=True`,
			);
		}
		if (ctx.sql === 'sqlite') {
			lines.push(`ConnectionStrings__Default: Data Source=/data/${snake}.db`);
		}
		if (ctx.hasRedis) {
			lines.push('ConnectionStrings__Redis: redis:6379,password=${REDIS_PASSWORD:?}');
		}
	}
	return lines;
}

function databaseServices(ctx: Context): { services: string[]; volumes: string[] } {
	const snake = ctx.vars['projectSnake']!;
	const services: string[] = [];
	const volumes: string[] = [];
	if (!databaseOnServer(ctx)) {
		return { services, volumes };
	}
	// Backups go to a volume, not into the runner's checkout: the next deploy's checkout would delete them.
	const keep = 'find /backups -name "*.$$ext" -mtime +14 -delete';
	if (ctx.sql === 'postgres') {
		services.push(`  db:
    image: ${images.postgres}
    restart: unless-stopped
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?}
      POSTGRES_DB: ${snake}
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d ${snake}"]
      interval: 5s
      timeout: 3s
      retries: 20

  # A dump when it starts and every 24 hours after, keeping two weeks.
  backup:
    image: ${images.postgres}
    restart: unless-stopped
    environment:
      PGHOST: db
      PGUSER: postgres
      PGPASSWORD: \${POSTGRES_PASSWORD:?}
      PGDATABASE: ${snake}
    volumes:
      - backups:/backups
    entrypoint:
      - sh
      - -c
      - |
        ext=dump
        while true; do
          pg_dump --format=custom --file=/backups/next.tmp && mv /backups/next.tmp "/backups/$$(date +%F).dump"
          ${keep}
          sleep 86400
        done
    depends_on:
      db:
        condition: service_healthy`);
		volumes.push('  pgdata:', '  backups:');
	}
	if (ctx.sql === 'sqlserver') {
		services.push(`  db:
    image: ${images.sqlserver}
    # SQL Server only runs on x86-64 servers, so not on ARM ones (like Oracle's Ampere).
    platform: linux/amd64
    restart: unless-stopped
    environment:
      ACCEPT_EULA: "Y"
      # Express is free in production (up to 10 GB per database). Set MSSQL_PID if you have a license.
      MSSQL_PID: \${MSSQL_PID:-Express}
      MSSQL_SA_PASSWORD: \${MSSQL_SA_PASSWORD:?}
    volumes:
      - mssqldata:/var/opt/mssql
    healthcheck:
      test: ["CMD-SHELL", "/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P \\"$\${MSSQL_SA_PASSWORD}\\" -Q 'SELECT 1' -b -o /dev/null"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 60s

  # A backup when it starts and every 24 hours after, keeping two weeks. SQL Server writes it itself, so it goes
  # into its own volume, under backup/.
  backup:
    image: ${images.sqlserver}
    platform: linux/amd64
    restart: unless-stopped
    environment:
      MSSQL_SA_PASSWORD: \${MSSQL_SA_PASSWORD:?}
    volumes:
      - mssqldata:/var/opt/mssql
    entrypoint:
      - bash
      - -c
      - |
        mkdir -p /var/opt/mssql/backup
        while true; do
          /opt/mssql-tools18/bin/sqlcmd -C -S db -U sa -P "$$MSSQL_SA_PASSWORD" -b \\
            -Q "BACKUP DATABASE [${snake}] TO DISK = N'/var/opt/mssql/backup/$$(date +%F).bak' WITH INIT"
          find /var/opt/mssql/backup -name '*.bak' -mtime +14 -delete
          sleep 86400
        done
    depends_on:
      db:
        condition: service_healthy`);
		volumes.push('  mssqldata:');
	}
	if (ctx.sql === 'sqlite') {
		services.push(`  # A copy when it starts and every 24 hours after, keeping two weeks. .backup copies safely while the API writes.
  backup:
    image: ${images.alpine}
    restart: unless-stopped
    volumes:
      # Not read-only: SQLite writes lock files next to the database even to read it.
      - data:/data
      - backups:/backups
    entrypoint:
      - sh
      - -c
      - |
        ext=db
        apk add --no-cache sqlite > /dev/null
        while true; do
          [ -f /data/${snake}.db ] && sqlite3 /data/${snake}.db ".backup /backups/next.tmp" && mv /backups/next.tmp "/backups/$$(date +%F).db"
          ${keep}
          sleep 86400
        done`);
		volumes.push('  data:', '  backups:');
	}
	if (ctx.hasRedis) {
		services.push(`  redis:
    image: ${images.redis}
    restart: unless-stopped
    environment:
      REDIS_PASSWORD: \${REDIS_PASSWORD:?}
    # A cache: no volume, so restarting it starts empty.
    command: ["sh", "-c", "exec redis-server --requirepass \\"$$REDIS_PASSWORD\\""]
    healthcheck:
      test: ["CMD-SHELL", "redis-cli -a \\"$$REDIS_PASSWORD\\" --no-auth-warning ping | grep -q PONG"]
      interval: 5s
      timeout: 3s
      retries: 10`);
	}
	return { services, volumes };
}

function compose(ctx: Context, api: AspnetApp): string {
	const name = ctx.answers.name;
	const router = `${name}-\${ENVIRONMENT}-${api.name}`;
	const env = ['ASPNETCORE_ENVIRONMENT: ${ENVIRONMENT}', ...serverConnections(ctx)];
	const { services, volumes } = databaseServices(ctx);
	const onServer = databaseOnServer(ctx);
	const dependsOn = [
		onServer && (ctx.sql === 'postgres' || ctx.sql === 'sqlserver') && 'db',
		onServer && ctx.hasRedis && 'redis',
	].filter((service): service is string => Boolean(service));
	const waitFor = (extra: string[] = []) => {
		const lines = [
			...dependsOn.map((service) => `      ${service}:\n        condition: service_healthy`),
			...extra,
		];
		return lines.length > 0 ? `\n    depends_on:\n${lines.join('\n')}` : '';
	};
	const sqliteVolume = ctx.sql === 'sqlite' ? '\n    volumes:\n      - data:/data' : '';

	const migrate = ctx.hasDatabase
		? `
  # Applies new migrations, then exits. deploy.yml runs it on its own before \`up\`, so if it fails, what's
  # running stays as it was. The profile keeps \`up\` from starting it.
  migrate:
    <<: *${api.name}
    entrypoint: ["./migrate"]
    restart: "no"
    profiles: [migrate]${sqliteVolume}${waitFor()}
`
		: '';
	const apiWaits = waitFor();

	return `# What runs on an environment's server. deploy.yml starts it there as ${name}-staging or ${name}-production,
# behind the proxy in proxy/compose.yaml. See docs/deploy.md.
name: ${name}-\${ENVIRONMENT:?}

x-${api.name}: &${api.name}
  build:
    context: ..
    dockerfile: ${api.name}/Dockerfile
  image: ${name}-${api.name}:\${ENVIRONMENT}
  environment:
${env.map((line) => `    ${line}`).join('\n')}
  # The API's secrets from team-secrets, as /run/secrets/${api.name}; Program.cs reads it.
  secrets: [${api.name}]

services:${migrate}
  ${api.name}:
    <<: *${api.name}
    restart: unless-stopped${sqliteVolume}${apiWaits}
    networks: [default, proxy]
    # A list, not a map: compose fills in \${ENVIRONMENT} only in values, and the router's name must differ
    # between staging and production when they share a server.
    labels:
      - traefik.enable=true
      - traefik.http.routers.${router}.rule=Host(\`\${DOMAIN:?}\`) && (PathPrefix(\`/api\`) || Path(\`/health\`))
      - traefik.http.routers.${router}.entrypoints=websecure
      - traefik.http.routers.${router}.tls.certresolver=letsencrypt
      - traefik.http.services.${router}.loadbalancer.server.port=8080
${services.length > 0 ? `\n${services.join('\n\n')}\n` : ''}
networks:
  # Shared with the proxy and every other project on the server; only the API joins it.
  proxy:
    external: true

secrets:
  ${api.name}:
    environment: ${secretName(api.name)}
${volumes.length > 0 ? `\nvolumes:\n${volumes.join('\n')}\n` : ''}`;
}

function proxyCompose(): string {
	return `# The one proxy on a server, shared by every project deployed there: it routes each domain to its app and gets
# its HTTPS certificate from Let's Encrypt. Start it once per server (docs/deploy.md):
#   ACME_EMAIL=you@example.com docker compose -f deploy/proxy/compose.yaml up -d
name: proxy

services:
  traefik:
    image: ${images.traefik}
    restart: unless-stopped
    command:
      - --providers.docker=true
      # Only containers that ask for it with traefik.enable are reachable.
      - --providers.docker.exposedbydefault=false
      - --providers.docker.network=proxy
      - --entrypoints.web.address=:80
      - --entrypoints.web.http.redirections.entrypoint.to=websecure
      - --entrypoints.websecure.address=:443
      - --certificatesresolvers.letsencrypt.acme.email=\${ACME_EMAIL:?Set ACME_EMAIL: Let's Encrypt writes there about expiring certificates}
      - --certificatesresolvers.letsencrypt.acme.storage=/certificates/acme.json
      - --certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=web
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - certificates:/certificates
    networks: [proxy]

networks:
  proxy:
    name: proxy

volumes:
  certificates:
`;
}

/** The GitHub secret geek secrets push writes an app's secrets to. Matches geek's GitHubSecretName. */
export function secretName(app: string): string {
	return `${app.toUpperCase().replaceAll('-', '_')}_SECRETS`;
}

/** Passwords the services on the server need, from the compose secrets in team-secrets. */
function passwordEnv(ctx: Context): string[] {
	if (!databaseOnServer(ctx)) {
		return [];
	}
	const keys = [
		ctx.sql === 'postgres' && 'POSTGRES_PASSWORD',
		ctx.sql === 'sqlserver' && 'MSSQL_SA_PASSWORD',
		ctx.hasRedis && 'REDIS_PASSWORD',
	].filter((key): key is string => Boolean(key));
	return keys.map(
		(key) => `          ${key}: \${{ fromJSON(secrets.COMPOSE_SECRETS || '{}').${key} }}`,
	);
}

function workflow(ctx: Context, api: AspnetApp): string {
	const branches = deployBranches(ctx);
	const passwords = passwordEnv(ctx);
	const required = [
		`[ -n "$DOMAIN" ] || missing="$missing\\n- the variable DOMAIN: the site's address, like ${ctx.answers.name}.example.com"`,
		`[ -n "$${secretName(api.name)}" ] || missing="$missing\\n- ${secretName(api.name)}: run  just secrets-push $ENVIRONMENT"`,
		...(passwords.length > 0
			? [
					'[ -n "$COMPOSE_SECRETS" ] || missing="$missing\\n- COMPOSE_SECRETS (the database passwords): run  just secrets-push $ENVIRONMENT"',
				]
			: []),
	];
	return `name: Deploy

# Promotions into ${branches.join(' and ')} deploy them. Each environment's server runs a GitHub runner labelled
# ${runnerLabel(ctx, '<environment>')}, which builds and starts everything right there: no image registry, nothing
# stored on GitHub. Setting up a server: docs/deploy.md.
on:
  push:
    branches: [${branches.join(', ')}]
  # Run it again from the Actions tab, e.g. after changing secrets. Re-running an older run deploys that version.
  workflow_dispatch:

# One deploy per environment at a time. A newer one waits rather than cancelling one halfway.
concurrency:
  group: deploy-\${{ github.ref_name }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
  server:
    name: ${ctx.hasDatabase && databaseOnServer(ctx) ? 'API and database' : 'API'}
    runs-on:
      - self-hosted
      - ${runnerLabel(ctx, '${{ github.ref_name }}')}
    environment:
      name: \${{ github.ref_name }}
      url: https://\${{ vars.DOMAIN }}
    timeout-minutes: 30
    env:
      ENVIRONMENT: \${{ github.ref_name }}
      DOMAIN: \${{ vars.DOMAIN }}
      ${secretName(api.name)}: \${{ secrets.${secretName(api.name)} }}${passwords.length > 0 ? `\n      COMPOSE_SECRETS: \${{ secrets.COMPOSE_SECRETS }}\n${passwords.map((line) => line.slice(4)).join('\n')}` : ''}
    steps:
      - name: Check the environment's settings
        run: |
          missing=""
${required.map((line) => `          ${line}`).join('\n')}
          if [ -n "$missing" ]; then
            printf "::error::The $ENVIRONMENT environment on GitHub is missing:%b\\nSee docs/deploy.md.\\n" "$missing"
            exit 1
          fi
      - uses: ${actions.checkout}
      - name: Build
        run: docker compose --file deploy/compose.yaml build${
			ctx.hasDatabase
				? `
      - name: Migrate
        # Before anything running is replaced: if this fails, the deploy stops and the site stays as it was.
        run: docker compose --file deploy/compose.yaml run --rm migrate`
				: ''
		}
      - name: Start
        run: docker compose --file deploy/compose.yaml up --detach --wait --remove-orphans
      - name: Check it answers
        # Retries while a first certificate is issued.
        run: curl --fail --silent --show-error --retry 12 --retry-delay 5 --retry-all-errors "https://$DOMAIN/health"
      - name: Clean up
        if: always()
        # Old images and build cache would fill the disk; what's running is kept.
        run: |
          docker image prune --force
          docker builder prune --force --filter until=168h
`;
}

function backupDocs(ctx: Context, environment: string): string {
	const name = ctx.answers.name;
	const snake = ctx.vars['projectSnake']!;
	const container = `${name}-${environment}-backup-1`;
	if (!databaseOnServer(ctx) || !ctx.hasDatabase) {
		return '';
	}
	const restore = {
		postgres: `docker exec ${container} pg_restore --clean --if-exists --dbname ${snake} /backups/2026-12-01.dump`,
		sqlserver: `docker exec ${container} bash -c '/opt/mssql-tools18/bin/sqlcmd -C -S db -U sa -P "$MSSQL_SA_PASSWORD" \\
  -Q "RESTORE DATABASE [${snake}] FROM DISK = N'\\''/var/opt/mssql/backup/2026-12-01.bak'\\'' WITH REPLACE"'`,
		sqlite: `docker exec ${container} sqlite3 /data/${snake}.db ".restore /backups/2026-12-01.db"`,
	}[ctx.sql!];
	const folder = ctx.sql === 'sqlserver' ? '/var/opt/mssql/backup' : '/backups';
	return `
## Backups

The database is backed up when it starts and every 24 hours after; two weeks are kept. They're on the same disk
as the database, so **copy them somewhere else** as well, e.g. nightly with cron:

\`\`\`sh
docker cp ${container}:${folder} ./${name}-${environment}-backups
\`\`\`

To restore one, stop the API, restore, and start it again:

\`\`\`sh
docker stop ${name}-${environment}-${ctx.backends[0]!.name}-1
${restore}
docker start ${name}-${environment}-${ctx.backends[0]!.name}-1
\`\`\`
`;
}

export function deployDoc(ctx: Context): {
	file: string;
	title: string;
	summary: string;
	body: string;
} {
	const name = ctx.answers.name;
	const api = ctx.backends[0]!;
	const [staging = 'staging', production = 'production'] = deployBranches(ctx);
	const onServer = databaseOnServer(ctx) && ctx.hasDatabase;
	const secretsToEdit = [
		`just secrets-edit ${api.name} ${staging}`,
		...(passwordEnv(ctx).length > 0 ? [`just secrets-edit compose ${staging}`] : []),
	];
	const managedNote =
		ctx.hasDatabase && !databaseOnServer(ctx)
			? `\nThe database is managed elsewhere: put its connection string in the API's secrets as
\`ConnectionStrings.Default\`. Migrations run against it on every deploy, before the new API starts.${ctx.hasRedis ? ' Redis too: `ConnectionStrings.Redis`.' : ''}\n`
			: '';
	return {
		file: 'deploy.md',
		title: 'Deploying',
		summary: `how ${staging} and ${production} get deployed, and setting up a server`,
		body: `
Merging into \`${staging}\` or \`${production}\` deploys it, usually with \`just promote ${staging}\`. The
[Deploy workflow](../.github/workflows/deploy.yml) runs on a GitHub runner installed on that environment's
server, which builds the images and starts them right there:

\`\`\`
just promote ${staging} ──▶ GitHub ──▶ runner on the ${staging} server ──▶ docker compose up
\`\`\`

Nothing is stored in an image registry, and the secrets go from GitHub straight into the containers: they're
never written into the checkout or a file you'd have to protect.

## What runs on the server

[\`deploy/compose.yaml\`](../deploy/compose.yaml), once per environment, as \`${name}-${staging}\` and
\`${name}-${production}\`:

| Service | |
|---|---|
| \`${api.name}\` | the API, on \`https://<DOMAIN>/api\` (and \`/health\`) |${ctx.hasDatabase ? '\n| `migrate` | applies new migrations before anything else changes, then exits |' : ''}${onServer && ctx.sql !== 'sqlite' ? '\n| `db` | the database, in a volume |' : ''}${onServer && ctx.sql === 'sqlite' ? '\n| | the SQLite file, in the `data` volume |' : ''}${onServer ? '\n| `backup` | a backup every 24 hours (below) |' : ''}${onServer && ctx.hasRedis ? '\n| `redis` | the cache, empty after a restart |' : ''}

In front of all projects on a server runs one proxy, [Traefik](https://traefik.io) from
[\`deploy/proxy/compose.yaml\`](../deploy/proxy/compose.yaml). It sends each domain to its app and gets the HTTPS
certificates from Let's Encrypt.
${managedNote}
## Setting up a server

Once per server. Staging and production can share one, and so can many projects.

1. A Linux server with [Docker](https://docs.docker.com/engine/install/), ports 80 and 443 open to the internet,
   and DNS records pointing each environment's domain at it.
2. Start the proxy, once (any project's copy of the file will do):
   \`\`\`sh
   ACME_EMAIL=you@example.com docker compose -f deploy/proxy/compose.yaml up -d
   \`\`\`
3. Install a GitHub runner: on GitHub, the organization's (or the repository's) **Settings → Actions → Runners →
   New self-hosted runner**, and follow the commands. Then:
   - run it as a service (\`sudo ./svc.sh install && sudo ./svc.sh start\`), as a user in the \`docker\` group;
   - give it the label of each environment it deploys: \`${runnerLabel(ctx, staging)}\`,
     \`${runnerLabel(ctx, production)}\`. One runner can carry the labels of many projects.

   Keep the repository private: a runner runs whatever a workflow tells it to, and on a public repository
   anyone can open a pull request.

## Setting up an environment

Once per environment, here for ${staging}:

1. The secrets, opened with the same keys as dev. Passwords are filled in with new random values; fill in the rest.
   \`\`\`sh
${secretsToEdit.map((line) => `   ${line}`).join('\n')}
   just secrets-push ${staging}
   \`\`\`
   \`secrets-push\` also creates the environment on GitHub. ([More on secrets](secrets.md).)
2. On GitHub, **Settings → Environments → ${staging} → Environment variables**: add \`DOMAIN\`, the site's address
   without https://, like \`${staging}.${name}.example.com\`.
3. \`just promote ${staging}\`, and watch it in the Actions tab.

If something's missing, the deploy's first step says what.

## Day to day

| You want to | Do |
|---|---|
| Deploy | \`just promote ${staging}\`, later \`just promote ${production}\` |
| Use changed secrets | \`just secrets-push ${staging}\`, then in the Actions tab: Deploy → **Run workflow** on \`${staging}\` |
| Roll back | re-run an earlier successful Deploy run: it deploys the code of that run |
| Read the logs | on the server: \`docker logs -f ${name}-${staging}-${api.name}-1\` |
| See what runs | on the server: \`docker compose -p ${name}-${staging} ps\` |

A deploy replaces the API container, so it's unreachable for a few seconds. Migrations run first: if they fail,
the deploy stops and the running version stays.
${backupDocs(ctx, production)}`,
	};
}
