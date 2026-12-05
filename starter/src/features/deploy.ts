import type { Context } from '../context.ts';
import { securityHeaders, securityHeadersDoc } from './security-headers.ts';
import { appDir, type AspnetApp, type FrontendApp, deploys, frontendHost } from '../model.ts';
import { node, images, deployTools } from '../versions.ts';
import { actions, setupSteps } from './ci.ts';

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

/** Frontends that deploy, with where. */
function frontends(ctx: Context): { app: FrontendApp; host: ReturnType<typeof frontendHost> }[] {
	return ctx.frontends.map((app) => ({ app, host: frontendHost(ctx.answers, app) }));
}

function serverFrontends(ctx: Context): FrontendApp[] {
	return frontends(ctx)
		.filter(({ host }) => host === 'server')
		.map(({ app }) => app);
}

/** Whether anything runs on the team's own servers, and so needs a runner there. */
function usesServer(ctx: Context): boolean {
	return ctx.backends.length > 0 || serverFrontends(ctx).length > 0;
}

/**
 * The GitHub variable that holds a server app's domain. The API and the first frontend share DOMAIN (the API
 * answers /api there); any other frontend on the server gets its own. So does a Next.js app next to an API: it
 * passes /api on itself, with the user's session.
 */
function domainVariable(ctx: Context, app: FrontendApp): string {
	const sharing = serverFrontends(ctx).filter((site) => !ctx.backends[0] || !isNext(site));
	return sharing.indexOf(app) === 0 ? 'DOMAIN' : `${envName(app.name)}_DOMAIN`;
}

/** The domains the API answers /api on: those of the frontends that call it directly from the browser. */
function apiDomainVariables(ctx: Context): string[] {
	return [
		'DOMAIN',
		...serverFrontends(ctx)
			.filter((app) => !isNext(app))
			.map((app) => domainVariable(ctx, app))
			.filter((variable) => variable !== 'DOMAIN'),
	];
}

function envName(app: string): string {
	return app.toUpperCase().replaceAll('-', '_');
}

/** Single-page apps read config.json at runtime and route in the browser; Astro sites are plain pages. */
function isSpa(app: FrontendApp): boolean {
	return app.framework === 'angular' || app.framework === 'react';
}

/** Next.js runs a Node server, and reads its settings from the environment while running. */
function isNext(app: FrontendApp): boolean {
	return app.framework === 'next';
}

/** Where a frontend's build ends up, from the repository root. */
function buildOutput(app: FrontendApp): string {
	return app.framework === 'angular'
		? `${appDir(app)}/dist/${app.name}/browser`
		: `${appDir(app)}/dist`;
}

/** The Dockerfiles built on the servers, for CI to check before a promotion. */
export function serverDockerfiles(ctx: Context): string[] {
	if (!deploys(ctx.answers) || !usesServer(ctx)) {
		return [];
	}
	return [...ctx.backends.slice(0, 1), ...serverFrontends(ctx)].map(
		(app) => `${appDir(app)}/Dockerfile`,
	);
}

export function deploy(ctx: Context): void {
	// WordPress goes to PHP hosting instead: wordpress-deploy.ts.
	if (!deploys(ctx.answers) || ctx.wordpress) {
		return;
	}
	const api = ctx.backends[0];
	const { project } = ctx;
	if (api) {
		project.addFile(`${appDir(api)}/Dockerfile`, dockerfile(ctx, api));
	}
	for (const { app, host } of frontends(ctx)) {
		if (host === 'server' && isNext(app)) {
			project.addFile(`${appDir(app)}/Dockerfile`, nextDockerfile(ctx, app));
		} else if (host === 'server') {
			project.addFile(`${appDir(app)}/Dockerfile`, frontendDockerfile(ctx, app));
			project.addFile(`${appDir(app)}/Caddyfile`, caddyfile(app));
		}
		if (host === 'cloudflare') {
			project.addFile(`${appDir(app)}/wrangler.jsonc`, wranglerConfig(ctx, app));
			if (api && isSpa(app)) {
				project.addFile(`${appDir(app)}/cloudflare/worker.js`, cloudflareWorker);
			}
		}
	}
	if (frontends(ctx).some(({ app }) => app.framework === 'astro')) {
		project.addFile('deploy/env-file.mjs', envFileScript);
	}
	if (serverFrontends(ctx).some(isNext)) {
		project.addFile('deploy/load-secrets.mjs', loadSecretsScript);
	}
	if (frontends(ctx).some(({ app, host }) => isNext(app) && host === 'vercel')) {
		project.addFile('deploy/vercel-env.mjs', vercelEnvScript);
	}
	if (usesServer(ctx)) {
		project.addFile('.dockerignore', dockerignore());
		project.addFile('deploy/compose.yaml', compose(ctx));
		project.addFile('deploy/proxy/compose.yaml', proxyCompose());
	}
	project.addFile('.github/workflows/deploy.yml', workflow(ctx));
	project.addLines('.gitignore', ['', '# Deploying', '.vercel/', '.wrangler/']);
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

/** What the build image needs to run the project's package manager. npm comes with Node. */
function packageManagerSetup(ctx: Context): string {
	switch (ctx.pm.name) {
		case 'pnpm':
		case 'yarn':
			return 'ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0\nRUN corepack enable\n';
		case 'bun':
			return `RUN npm install --global bun@${node.bun}\n`;
		default:
			return '';
	}
}

function frontendDockerfile(ctx: Context, app: FrontendApp): string {
	const build = ctx.pm.run(app, 'build');
	const buildStep = isSpa(app)
		? `RUN ${build}`
		: `# The site's settings from team-secrets, as the .env file Astro reads while building.
RUN --mount=type=secret,id=${app.name},required=false \\
    node deploy/env-file.mjs /run/secrets/${app.name} ${appDir(app)}/.env.production && ${build}`;
	return `# Built from the repository root (deploy/compose.yaml sets the context): the workspace installs as a whole.
FROM ${images.node} AS build
${packageManagerSetup(ctx)}WORKDIR /src
COPY . .
RUN ${ctx.pm.ciInstall}
${buildStep}

# Only the built files are served; Node and the packages stay behind in the build stage.
FROM ${images.caddy}
COPY ${appDir(app)}/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/${buildOutput(app)} /srv
`;
}

function nextDockerfile(ctx: Context, app: FrontendApp): string {
	const api = ctx.backends[0];
	return `# Built from the repository root (deploy/compose.yaml sets the context): the workspace installs as a whole.
FROM ${images.node} AS build
${packageManagerSetup(ctx)}WORKDIR /src
COPY . .
RUN ${ctx.pm.ciInstall}
# Standalone: a server.js with only the packages it uses (next.config.ts).
ENV NEXT_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1${
		api
			? `
# The rewrite of /api to the API is fixed at build time; inside compose the API is always at this address.
ENV API_URL=http://${api.name}:8080`
			: ''
	}
RUN ${ctx.pm.run(app, 'build')} && mkdir -p ${appDir(app)}/public

FROM ${images.node}
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 SECRETS_FILE=/run/secrets/${app.name}
COPY --from=build /src/${appDir(app)}/.next/standalone ./
# The standalone build leaves the static files out: a CDN could serve them. Here the server does.
COPY --from=build /src/${appDir(app)}/.next/static ./${appDir(app)}/.next/static
COPY --from=build /src/${appDir(app)}/public ./${appDir(app)}/public
COPY deploy/load-secrets.mjs ./
USER node
CMD ["node", "--import", "./load-secrets.mjs", "${appDir(app)}/server.js"]
`;
}

function caddyfile(app: FrontendApp): string {
	const spa = isSpa(app);
	return `# Serves the built ${spa ? 'app' : 'site'} on the server (deploy/compose.yaml). The proxy in front of it handles HTTPS.
:80 {
	root * /srv
	encode zstd gzip
	# Browsers check for a newer version each time (cheap: unchanged files answer 304), so a deploy shows up at once.
	header Cache-Control no-cache
	# See docs/deploy.md, Security headers.
	header {
${securityHeaders.map(([key, value]) => `\t\t${key} "${value}"`).join('\n')}
	}
${
	spa
		? `	# Paths the app routes itself, like /products/new, get the app.
	try_files {path} /index.html
	file_server
`
		: `	file_server
	handle_errors 404 {
		rewrite * /404.html
		file_server
	}
`
}}
`;
}

function wranglerConfig(ctx: Context, app: FrontendApp): string {
	const proxiesApi = Boolean(ctx.backends[0]) && isSpa(app);
	const output = buildOutput(app).slice(appDir(app).length + 1);
	const notFound = isSpa(app) ? 'single-page-application' : '404-page';
	return `// Deploys the built ${isSpa(app) ? 'app' : 'site'} to Cloudflare Workers (.github/workflows/deploy.yml), as
// ${ctx.answers.name}-${app.name}-<environment>. See docs/deploy.md.
{
	"name": "${ctx.answers.name}-${app.name}",
	"compatibility_date": "${deployTools.cloudflareCompatibilityDate}",${
		proxiesApi
			? `
	// Requests to /api go to the API on its server (worker.js); everything else is served from the build.
	"main": "cloudflare/worker.js",`
			: ''
	}
	"assets": {
		"directory": "./${output}",
		"not_found_handling": "${notFound}"${proxiesApi ? ',\n\t\t"run_worker_first": ["/api/*"]' : ''}
	}
}
`;
}

const cloudflareWorker = `// Runs only for /api (wrangler.jsonc): passes the request on to the API on its server, so the app keeps
// calling its own address and needs no CORS. API_URL is set by the deploy workflow.
export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		return fetch(new Request(env.API_URL + url.pathname + url.search, request));
	},
};
`;

const envFileScript = `// Writes an app's secrets from team-secrets (JSON, as GitHub holds them) as a .env file, for builds that read
// one: node deploy/env-file.mjs <json file, or - for stdin> <.env file>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const [from, to] = process.argv.slice(2);
if (!from || !to) {
	console.error('Usage: node deploy/env-file.mjs <json file | -> <.env file>');
	process.exit(1);
}
if (from !== '-' && !existsSync(from)) {
	process.exit(0);
}
const text = readFileSync(from === '-' ? 0 : from, 'utf8').trim();
const values = text ? JSON.parse(text) : {};
// JSON strings are valid double-quoted .env values, escapes included.
const lines = Object.entries(values).map(([key, value]) => \`\${key}=\${JSON.stringify(String(value))}\`);
writeFileSync(to, lines.length > 0 ? lines.join('\\n') + '\\n' : '');
`;

const loadSecretsScript = `// Runs before the Next.js server starts (its Dockerfile): puts the app's secrets from team-secrets, which
// compose hands over as JSON in SECRETS_FILE, into process.env, where the app reads its settings.
import { existsSync, readFileSync } from 'node:fs';

const file = process.env['SECRETS_FILE'];
const text = file && existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
for (const [key, value] of Object.entries(text ? JSON.parse(text) : {})) {
	// Empty means "not set": staging and production start with dev's names and no values. What compose sets
	// (API_URL) stays.
	if (value !== '' && value !== null && process.env[key] === undefined) {
		process.env[key] = String(value);
	}
}
`;

const vercelEnvScript = `// Turns an app's secrets from team-secrets (JSON on stdin, as GitHub holds them) into --env arguments for
// vercel deploy, so the deployment runs with them. NUL-separated for xargs -0: values may hold anything.
import { readFileSync } from 'node:fs';

const text = readFileSync(0, 'utf8').trim();
const values = {
	...(text ? JSON.parse(text) : {}),
	// From the environment's DOMAIN on GitHub rather than the secrets.
	...(process.env['API_URL'] ? { API_URL: process.env['API_URL'] } : {}),
};
for (const [key, value] of Object.entries(values)) {
	// Empty means "not set": staging and production start with dev's names and no values.
	if (value !== '' && value !== null) {
		process.stdout.write(\`--env\\0\${key}=\${value}\\0\`);
	}
}
`;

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
				`ConnectionStrings__Default: Host=db;Database=\${POSTGRES_DB:-${snake}};Username=\${POSTGRES_USER:-postgres};Password=\${POSTGRES_PASSWORD:?};GSS Encryption Mode=Disable`,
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
    # Postgres creates the user and the database on its first start only: changing them later changes nothing.
    environment:
      POSTGRES_USER: \${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?}
      POSTGRES_DB: \${POSTGRES_DB:-${snake}}
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $\${POSTGRES_USER} -d $\${POSTGRES_DB}"]
      interval: 5s
      timeout: 3s
      retries: 20

  # A dump when it starts and every 24 hours after, keeping two weeks.
  backup:
    image: ${images.postgres}
    restart: unless-stopped
    environment:
      PGHOST: db
      PGUSER: \${POSTGRES_USER:-postgres}
      PGPASSWORD: \${POSTGRES_PASSWORD:?}
      PGDATABASE: \${POSTGRES_DB:-${snake}}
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

/** Traefik labels that send a domain (and, for the API, only some paths) to a service. */
function routeLabels(ctx: Context, service: string, rule: string, port: number): string {
	const router = `${ctx.answers.name}-\${ENVIRONMENT}-${service}`;
	return `    # A list, not a map: compose fills in \${ENVIRONMENT} only in values, and the router's name must differ
    # between staging and production when they share a server.
    labels:
      - traefik.enable=true
      - traefik.http.routers.${router}.rule=${rule}
      - traefik.http.routers.${router}.entrypoints=websecure
      - traefik.http.routers.${router}.tls.certresolver=letsencrypt
      - traefik.http.services.${router}.loadbalancer.server.port=${port}`;
}

function apiServices(ctx: Context, api: AspnetApp): string {
	const onServer = databaseOnServer(ctx);
	const dependsOn = [
		onServer && (ctx.sql === 'postgres' || ctx.sql === 'sqlserver') && 'db',
		onServer && ctx.hasRedis && 'redis',
	].filter((service): service is string => Boolean(service));
	const waitFor =
		dependsOn.length > 0
			? `\n    depends_on:\n${dependsOn.map((service) => `      ${service}:\n        condition: service_healthy`).join('\n')}`
			: '';
	const sqliteVolume = ctx.sql === 'sqlite' ? '\n    volumes:\n      - data:/data' : '';
	// The API answers /api on the domain of every frontend next to it, so they call it without CORS.
	const hosts = apiDomainVariables(ctx)
		.map((variable) => `Host(\`\${${variable}:?}\`)`)
		.join(' || ');
	const rule = `${hosts.includes('||') ? `(${hosts})` : hosts} && (PathPrefix(\`/api\`) || Path(\`/health\`))`;

	const migrate = ctx.hasDatabase
		? `
  # Applies new migrations, then exits. deploy.yml runs it on its own before \`up\`, so if it fails, what's
  # running stays as it was. The profile keeps \`up\` from starting it.
  migrate:
    <<: *${api.name}
    entrypoint: ["./migrate"]
    restart: "no"
    profiles: [migrate]${sqliteVolume}${waitFor}
`
		: '';
	return `${migrate}
  ${api.name}:
    <<: *${api.name}
    restart: unless-stopped${sqliteVolume}${waitFor}
    networks: [default, proxy]
${routeLabels(ctx, api.name, rule, 8080)}`;
}

function apiAnchor(ctx: Context, api: AspnetApp): string {
	const env = ['ASPNETCORE_ENVIRONMENT: ${ENVIRONMENT}', ...serverConnections(ctx)];
	return `x-${api.name}: &${api.name}
  build:
    context: ..
    dockerfile: ${appDir(api)}/Dockerfile
  image: ${ctx.answers.name}-${api.name}:\${ENVIRONMENT}
  environment:
${env.map((line) => `    ${line}`).join('\n')}
  # The API's secrets from team-secrets, as /run/secrets/${api.name}; Program.cs reads it.
  secrets: [${api.name}]

`;
}

function nextService(ctx: Context, app: FrontendApp): string {
	const api = ctx.backends[0];
	return `
  ${app.name}:
    build:
      context: ..
      dockerfile: ${appDir(app)}/Dockerfile
    image: ${ctx.answers.name}-${app.name}:\${ENVIRONMENT}
    restart: unless-stopped${
		api
			? `
    environment:
      # Server-side calls and /api go straight to the API, inside this project's network.
      API_URL: http://${api.name}:8080`
			: ''
	}
    # The app's settings from team-secrets; load-secrets.mjs puts them in process.env.
    secrets: [${app.name}]
    networks: [${api ? 'default, proxy' : 'proxy'}]
${routeLabels(ctx, app.name, `Host(\`\${${domainVariable(ctx, app)}:?}\`)`, 3000)}`;
}

function frontendService(ctx: Context, app: FrontendApp): string {
	if (isNext(app)) {
		return nextService(ctx, app);
	}
	const spa = isSpa(app);
	const buildSecret = spa
		? ''
		: `\n      # The site's settings, for the build (the Dockerfile writes them as .env).\n      secrets: [${app.name}]`;
	const runtimeSecret = spa
		? `
    # The app's settings from team-secrets, served as /config.json: the image is the same for every environment.
    secrets:
      - source: ${app.name}
        target: /srv/config.json`
		: '';
	return `
  ${app.name}:
    build:
      context: ..
      dockerfile: ${appDir(app)}/Dockerfile${buildSecret}
    image: ${ctx.answers.name}-${app.name}:\${ENVIRONMENT}
    restart: unless-stopped${runtimeSecret}
    networks: [proxy]
${routeLabels(ctx, app.name, `Host(\`\${${domainVariable(ctx, app)}:?}\`)`, 80)}`;
}

function compose(ctx: Context): string {
	const name = ctx.answers.name;
	const api = ctx.backends[0];
	const sites = serverFrontends(ctx);
	const { services, volumes } = api ? databaseServices(ctx) : { services: [], volumes: [] };
	const secrets = [...(api ? [api.name] : []), ...sites.map((app) => app.name)];

	return `# What runs on an environment's server. deploy.yml starts it there as ${name}-staging or ${name}-production,
# behind the proxy in proxy/compose.yaml. See docs/deploy.md.
name: ${name}-\${ENVIRONMENT:?}

${api ? apiAnchor(ctx, api) : ''}services:${api ? apiServices(ctx, api) : ''}
${sites.map((app) => frontendService(ctx, app)).join('\n')}${services.length > 0 ? `\n${services.join('\n\n')}\n` : ''}
networks:
  # Shared with the proxy and every other project on the server; only what it routes to joins it.
  proxy:
    external: true

# Each app's secrets, as GitHub hands them to the deploy (geek secrets push).
secrets:
${secrets.map((app) => `  ${app}:\n    environment: ${secretName(app)}`).join('\n')}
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
      - --certificatesresolvers.letsencrypt.acme.email=\${ACME_EMAIL:?Set ACME_EMAIL to where Let's Encrypt should write about expiring certificates}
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
/** The compose secrets the deploy reads: the passwords, and Postgres's user and database where they're set. */
function composeEnv(ctx: Context): string[] {
	if (!databaseOnServer(ctx)) {
		return [];
	}
	const keys = [
		ctx.sql === 'postgres' && 'POSTGRES_USER',
		ctx.sql === 'postgres' && 'POSTGRES_PASSWORD',
		ctx.sql === 'postgres' && 'POSTGRES_DB',
		ctx.sql === 'sqlserver' && 'MSSQL_SA_PASSWORD',
		ctx.hasRedis && 'REDIS_PASSWORD',
	].filter((key): key is string => Boolean(key));
	return keys.map(
		(key) => `          ${key}: \${{ fromJSON(secrets.COMPOSE_SECRETS || '{}').${key} }}`,
	);
}

/** A shell step that fails with one clear message listing every setting the environment lacks. */
function checkSettings(required: string[]): string {
	return `      - name: Check the environment's settings
        run: |
          missing=""
${required.map((line) => `          ${line}`).join('\n')}
          if [ -n "$missing" ]; then
            printf "::error::The $ENVIRONMENT environment on GitHub is missing:%b\\nSee docs/deploy.md.\\n" "$missing"
            exit 1
          fi`;
}

function requireVariable(name: string, what: string): string {
	return `[ -n "$${name}" ] || missing="$missing\\n- ${what}"`;
}

function serverJob(ctx: Context): string {
	const api = ctx.backends[0];
	const sites = serverFrontends(ctx);
	const composeSecrets = composeEnv(ctx);
	const domains = [
		'DOMAIN',
		...sites.map((app) => domainVariable(ctx, app)).filter((variable) => variable !== 'DOMAIN'),
	];
	const secretApps = [...(api ? [api.name] : []), ...sites.map((app) => app.name)];
	const required = [
		...domains
			.filter((variable) => variable !== 'DOMAIN')
			.map((variable) =>
				requireVariable(
					variable,
					`the variable ${variable}: ${variable === 'DOMAIN' ? "the site's address" : 'an address'}, like ${ctx.answers.name}.example.com`,
				),
			),
		...secretApps
			.filter((app) => sites.find((site) => site.name === app)?.framework !== 'astro')
			.map((app) =>
				requireVariable(
					secretName(app),
					`${secretName(app)}: run  just secrets-push $ENVIRONMENT`,
				),
			),
		...(composeSecrets.length > 0
			? [
					requireVariable(
						'COMPOSE_SECRETS',
						'COMPOSE_SECRETS (the database passwords): run  just secrets-push $ENVIRONMENT',
					),
				]
			: []),
	];
	const settingsEnv = [
		'ENVIRONMENT: ${{ github.ref_name }}',
		...domains.map((variable) => `${variable}: \${{ vars.${variable} }}`),
		...secretApps.map((app) => `${secretName(app)}: \${{ secrets.${secretName(app)} }}`),
		...(composeSecrets.length > 0 ? ['COMPOSE_SECRETS: ${{ secrets.COMPOSE_SECRETS }}'] : []),
	];
	const env = [...settingsEnv, ...composeSecrets.map((line) => line.trim())];
	const what = [
		api && (ctx.hasDatabase && databaseOnServer(ctx) ? 'API and database' : 'API'),
		...sites.map((app) => `${appDir(app)}/`),
	].filter(Boolean);
	return `
  # On GitHub's runners, so an environment that isn't set up yet is skipped right away: the server job would
  # otherwise wait a day for a runner that doesn't exist yet.
  settings:
    name: Server settings
    runs-on: ubuntu-latest
    environment:
      name: \${{ github.ref_name }}
    timeout-minutes: 5
    outputs:
      ready: \${{ steps.check.outputs.ready }}
    env:
${settingsEnv.map((line) => `      ${line}`).join('\n')}
    steps:
      - name: Check the environment's settings
        id: check
        run: |
          if [ -z "$DOMAIN" ]; then
            echo "::notice::$ENVIRONMENT isn't set up for a server yet (no DOMAIN variable), so nothing was deployed there. See docs/deploy.md."
            echo "ready=false" >> "$GITHUB_OUTPUT"
            exit 0
          fi
          missing=""
${required.map((line) => `          ${line}`).join('\n')}
          if [ -n "$missing" ]; then
            printf "::error::The $ENVIRONMENT environment on GitHub is missing:%b\\nSee docs/deploy.md.\\n" "$missing"
            exit 1
          fi
          echo "ready=true" >> "$GITHUB_OUTPUT"

  server:
    name: ${what.join(', ')} on the server
    needs: settings
    if: needs.settings.outputs.ready == 'true'
    runs-on:
      - self-hosted
      - ${runnerLabel(ctx, '${{ github.ref_name }}')}
    environment:
      name: \${{ github.ref_name }}
      url: https://\${{ vars.DOMAIN }}
    timeout-minutes: 30
    env:
${env.map((line) => `      ${line}`).join('\n')}
    steps:
      - uses: ${actions.checkout}
      - name: Build
        run: docker compose --file deploy/compose.yaml build${
			ctx.hasDatabase && api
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
        run: curl --fail --silent --show-error --retry 12 --retry-delay 5 --retry-all-errors "https://$DOMAIN/${api ? 'health' : ''}"
      - name: Clean up
        if: always()
        # Old images and build cache would fill the disk; what's running is kept. The cache makes the next deploy
        # quicker, and every project on the server shares it, so it's capped as a whole: the oldest goes first.
        run: |
          docker image prune --force
          docker builder prune --force --max-used-space 10gb
`;
}

/** Puts the app's settings where its build reads them: config.json for an app, a .env file for a site. */
function settingsStep(app: FrontendApp): string {
	const secret = secretName(app.name);
	if (isNext(app)) {
		return '';
	}
	return isSpa(app)
		? `      - name: Settings
        run: printf '%s' "$${secret}" > ${appDir(app)}/public/config.json`
		: `      - name: Settings
        run: node deploy/env-file.mjs - ${appDir(app)}/.env.production <<< "$${secret}"`;
}

function vercelJob(ctx: Context, app: FrontendApp): string {
	const vercel = (command: string) =>
		ctx.pm.dlx(`vercel@${deployTools.vercel} ${command} --token "$VERCEL_TOKEN"`);
	const api = ctx.backends[0];
	// Next.js passes /api on itself (next.config.ts), so it only needs to know where the API is.
	const proxiesApi = Boolean(api) && (isSpa(app) || isNext(app));
	const projectVariable = `${envName(app.name)}_VERCEL_PROJECT_ID`;
	// Rewrites apply only when no file matches, so the built files are served first.
	const rewrites = [
		proxiesApi &&
			isSpa(app) &&
			'{ "source": "/api/:path*", "destination": "$API_URL/api/:path*" }',
		isSpa(app) && '{ "source": "/(.*)", "destination": "/index.html" }',
	].filter(Boolean);
	// The build settings travel with the deploy, so whatever the Vercel project was created with doesn't matter.
	const settings = [
		`"framework": "${{ angular: 'angular', react: 'vite', next: 'nextjs', astro: 'astro' }[app.framework]}"`,
		!isNext(app) && `"outputDirectory": "${buildOutput(app).slice(appDir(app).length + 1)}"`,
		rewrites.length > 0 && `"rewrites": [${rewrites.join(', ')}]`,
		// Next.js sets its own, in next.config.ts.
		!isNext(app) &&
			`"headers": [{ "source": "/(.*)", "headers": [${securityHeaders.map(([key, value]) => `{ "key": "${key}", "value": "${value}" }`).join(', ')}] }]`,
	].filter(Boolean);
	return `
  ${app.name}:
    name: ${appDir(app)}/ on Vercel
    runs-on: ubuntu-latest
    environment:
      name: \${{ github.ref_name }}
    timeout-minutes: 20
    env:
      ENVIRONMENT: \${{ github.ref_name }}
      ${secretName(app.name)}: \${{ secrets.${secretName(app.name)} }}
      VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}
      VERCEL_ORG_ID: \${{ vars.VERCEL_ORG_ID }}
      VERCEL_PROJECT_ID: \${{ vars.${projectVariable} }}${proxiesApi ? `\n      API_URL: \${{ vars.DOMAIN && format('https://{0}', vars.DOMAIN) || '' }}` : ''}
    steps:
${checkSettings([
	requireVariable(
		'VERCEL_TOKEN',
		'the secret VERCEL_TOKEN: a token from vercel.com/account/tokens',
	),
	requireVariable('VERCEL_ORG_ID', "the variable VERCEL_ORG_ID: your Vercel team's ID"),
	requireVariable(
		'VERCEL_PROJECT_ID',
		`the variable ${projectVariable}: the ID of this environment's Vercel project`,
	),
	...(app.framework !== 'astro'
		? [
				requireVariable(
					secretName(app.name),
					`${secretName(app.name)}: run  just secrets-push $ENVIRONMENT`,
				),
			]
		: []),
	...(proxiesApi
		? [requireVariable('API_URL', "the variable DOMAIN: the API server's address")]
		: []),
])}
${setupSteps(ctx, '      ', true)}${settingsStep(app) ? `\n${settingsStep(app)}` : ''}
      - name: Point the Vercel project at ${appDir(app)}/
        # Vercel builds a monorepo's app from the repository root, told which folder holds it. Set here, so the
        # project needs no setting up by hand.
        run: >-
          curl --fail --silent --show-error --output /dev/null --request PATCH
          --header "Authorization: Bearer $VERCEL_TOKEN" --header "Content-Type: application/json"
          --data '{"rootDirectory": "${appDir(app)}"}'
          "https://api.vercel.com/v9/projects/$VERCEL_PROJECT_ID?teamId=$VERCEL_ORG_ID"
      # Vercel's documented way to deploy from CI: its CLI builds, then uploads the result.
      - run: ${vercel('pull --yes --environment=production')}
      - name: Build settings${
			isSpa(app)
				? `
        # ${proxiesApi ? '/api goes to the API on your server, so the app calls its own address and needs no CORS. ' : ''}Paths the app routes itself get the app.`
				: ''
		}
        run: |
          cat > ${appDir(app)}/vercel.json <<EOF
          { ${settings.join(', ')} }
          EOF
      - run: ${vercel('build --prod')}${
			isNext(app)
				? `
      - name: Deploy, with the app's settings from team-secrets
        run: node deploy/vercel-env.mjs <<< "$${secretName(app.name)}" | xargs -0 ${vercel('deploy --prebuilt --prod')}`
				: `
      - run: ${vercel('deploy --prebuilt --prod')}`
		}
`;
}

function cloudflareJob(ctx: Context, app: FrontendApp): string {
	const proxiesApi = Boolean(ctx.backends[0]) && isSpa(app);
	return `
  ${app.name}:
    name: ${appDir(app)}/ on Cloudflare
    runs-on: ubuntu-latest
    environment:
      name: \${{ github.ref_name }}
    timeout-minutes: 20
    env:
      ENVIRONMENT: \${{ github.ref_name }}
      ${secretName(app.name)}: \${{ secrets.${secretName(app.name)} }}
      CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
      CLOUDFLARE_ACCOUNT_ID: \${{ vars.CLOUDFLARE_ACCOUNT_ID }}${proxiesApi ? `\n      API_URL: \${{ vars.DOMAIN && format('https://{0}', vars.DOMAIN) || '' }}` : ''}
    steps:
${checkSettings([
	requireVariable(
		'CLOUDFLARE_API_TOKEN',
		'the secret CLOUDFLARE_API_TOKEN: a token with the "Edit Cloudflare Workers" template',
	),
	requireVariable('CLOUDFLARE_ACCOUNT_ID', 'the variable CLOUDFLARE_ACCOUNT_ID'),
	...(isSpa(app)
		? [
				requireVariable(
					secretName(app.name),
					`${secretName(app.name)}: run  just secrets-push $ENVIRONMENT`,
				),
			]
		: []),
	...(proxiesApi
		? [requireVariable('API_URL', "the variable DOMAIN: the API server's address")]
		: []),
])}
${setupSteps(ctx, '      ', true)}
${settingsStep(app)}
      - run: ${ctx.pm.run(app, 'build')}
      - name: Security headers
        # Cloudflare sends them with the built files (docs/deploy.md, Security headers).
        run: |
          cat > ${buildOutput(app)}/_headers <<'EOF'
          /*
${securityHeaders.map(([key, value]) => `            ${key}: ${value}`).join('\n')}
          EOF
      - run: ${ctx.pm.dlx(`wrangler@${deployTools.wrangler} deploy --config ${appDir(app)}/wrangler.jsonc --name "${ctx.answers.name}-${app.name}-$ENVIRONMENT"${proxiesApi ? ' --var "API_URL:$API_URL"' : ''}`)}
`;
}

function workflow(ctx: Context): string {
	const branches = deployBranches(ctx);
	const jobs = [
		usesServer(ctx) && serverJob(ctx),
		...frontends(ctx).map(({ app, host }) =>
			host === 'vercel'
				? vercelJob(ctx, app)
				: host === 'cloudflare'
					? cloudflareJob(ctx, app)
					: '',
		),
	].filter(Boolean);
	const how = usesServer(ctx)
		? `# Each environment's server runs a GitHub runner labelled ${runnerLabel(ctx, '<environment>')}, which builds and
# starts what runs there: no image registry, nothing stored on GitHub. `
		: '# ';
	return `name: Deploy

# Promotions into ${branches.join(' and ')} deploy them.
${how}Setting up: docs/deploy.md.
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

jobs:${jobs.join('')}`;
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

function serverDocs(ctx: Context, staging: string, production: string): string {
	const name = ctx.answers.name;
	const api = ctx.backends[0];
	const onServer = Boolean(api) && databaseOnServer(ctx) && ctx.hasDatabase;
	const rows = [
		api && `| \`${api.name}\` | the API, on \`https://<DOMAIN>/api\` (and \`/health\`) |`,
		api &&
			ctx.hasDatabase &&
			'| `migrate` | applies new migrations before anything else changes, then exits |',
		onServer && ctx.sql !== 'sqlite' && '| `db` | the database, in a volume |',
		onServer && ctx.sql === 'sqlite' && '| | the SQLite file, in the `data` volume |',
		onServer && '| `backup` | a backup every 24 hours ([below](#backups)) |',
		api &&
			databaseOnServer(ctx) &&
			ctx.hasRedis &&
			'| `redis` | the cache, empty after a restart |',
		...serverFrontends(ctx).map((app) =>
			isNext(app)
				? `| \`${app.name}\` | the Next.js server on \`https://<${domainVariable(ctx, app)}>\`${api ? ', which passes `/api` on to the API itself' : ''} |`
				: `| \`${app.name}\` | the built ${isSpa(app) ? 'app' : 'site'}, served by Caddy on \`https://<${domainVariable(ctx, app)}>\` |`,
		),
	].filter(Boolean);
	return `
## On your server

[\`deploy/compose.yaml\`](../deploy/compose.yaml) runs once per environment, as \`${name}-${staging}\` and
\`${name}-${production}\`. The environment's GitHub runner builds the images and starts them right there:
nothing goes through an image registry, and the secrets go from GitHub straight into the containers.

| Service | |
|---|---|
${rows.join('\n')}

In front of all projects on a server runs one proxy, [Traefik](https://traefik.io) from
[\`deploy/proxy/compose.yaml\`](../deploy/proxy/compose.yaml). It sends each domain to its app and gets the HTTPS
certificates from Let's Encrypt.${
		api && ctx.hasDatabase && !databaseOnServer(ctx)
			? `

The database is managed elsewhere: put its connection string in the API's secrets as
\`ConnectionStrings.Default\`. Migrations run against it on every deploy, before the new API starts.${ctx.hasRedis ? ' Redis too: `ConnectionStrings.Redis`.' : ''}`
			: ''
	}

### Setting up a server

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
`;
}

function platformDocs(ctx: Context): string {
	const vercel = frontends(ctx).filter(({ host }) => host === 'vercel');
	const cloudflare = frontends(ctx).filter(({ host }) => host === 'cloudflare');
	const api = ctx.backends[0];
	const parts: string[] = [];
	if (vercel.length > 0) {
		parts.push(`
## On Vercel

${vercel.map(({ app }) => `\`${appDir(app)}/\``).join(', ')}: GitHub Actions builds ${vercel.length > 1 ? 'them' : 'it'} with Vercel's CLI and uploads the result, so Vercel
doesn't need access to the repository.${api ? ' Requests to `/api` are passed on to the API on your server: the app calls its own address and needs no CORS.' : ''}${vercel.some(({ app }) => isNext(app)) ? " A Next.js app gets its secrets from team-secrets as the deployment's environment variables." : ''}

Once, on Vercel: create a token (**Account Settings → Tokens**) and note your team's ID (**Team Settings →
General**). Per environment, create a project for each app, named e.g. \`${ctx.answers.name}-${vercel[0]!.app.name}-staging\`:
\`\`\`sh
${ctx.pm.dlx(`vercel@${deployTools.vercel} project add ${ctx.answers.name}-${vercel[0]!.app.name}-staging`)}
\`\`\`
Its build settings come with each deploy, so there's nothing to set up in it. Add your domain to it under
**Settings → Domains**.
`);
	}
	if (cloudflare.length > 0) {
		parts.push(`
## On Cloudflare

${cloudflare.map(({ app }) => `\`${appDir(app)}/\``).join(', ')}: GitHub Actions builds ${cloudflare.length > 1 ? 'them' : 'it'} and deploys ${cloudflare.length > 1 ? 'each' : 'it'} as a Worker with static assets
(\`wrangler.jsonc\` in the app), named \`${ctx.answers.name}-<app>-<environment>\`.${api && cloudflare.some(({ app }) => isSpa(app)) ? ' A few lines in `cloudflare/worker.js` pass requests to `/api` on to the API on your server, so the app calls its own address and needs no CORS.' : ''}

Once, on Cloudflare: create an API token with the **Edit Cloudflare Workers** template and note your account ID
(on the Workers overview page). After the first deploy, add your domain to the Worker under **Settings → Domains
& Routes**.
`);
	}
	return parts.join('');
}

function environmentSettings(ctx: Context, staging: string): string {
	const api = ctx.backends[0];
	const variables: string[] = [];
	const secrets: string[] = [];
	if (usesServer(ctx)) {
		variables.push(
			`\`DOMAIN\`: the address${api && serverFrontends(ctx).some((app) => domainVariable(ctx, app) === 'DOMAIN') ? ' of the site and the API' : ''}, without https://, like \`${staging}.${ctx.answers.name}.example.com\``,
		);
		for (const app of serverFrontends(ctx)) {
			const variable = domainVariable(ctx, app);
			if (variable !== 'DOMAIN') {
				variables.push(`\`${variable}\`: the address of \`${appDir(app)}/\``);
			}
		}
	}
	if (frontends(ctx).some(({ host }) => host === 'vercel')) {
		variables.push("`VERCEL_ORG_ID`: your Vercel team's ID");
		for (const { app } of frontends(ctx).filter(({ host }) => host === 'vercel')) {
			variables.push(
				`\`${envName(app.name)}_VERCEL_PROJECT_ID\`: the ID of the ${staging} project for \`${appDir(app)}/\` (its **Settings**)`,
			);
		}
		secrets.push('`VERCEL_TOKEN`');
	}
	if (frontends(ctx).some(({ host }) => host === 'cloudflare')) {
		variables.push('`CLOUDFLARE_ACCOUNT_ID`');
		secrets.push('`CLOUDFLARE_API_TOKEN`');
	}
	const edits = [
		...ctx.answers.apps.map((app) => `just secrets-edit ${app.name} ${staging}`),
		...(composeEnv(ctx).length > 0 ? [`just secrets-edit compose ${staging}`] : []),
	];
	return `
## Setting up an environment

Once per environment, here for ${staging}:

1. The secrets, opened with the same keys as dev. Passwords are filled in with new random values; fill in the rest.
   \`\`\`sh
${edits.map((line) => `   ${line}`).join('\n')}
   just secrets-push ${staging}
   \`\`\`
   \`secrets-push\` also creates the environment on GitHub. ([More on secrets](secrets.md).)
2. On GitHub, **Settings → Environments → ${staging}**. Environment variables:
${variables.map((line) => `   - ${line}`).join('\n')}${secrets.length > 0 ? `\n\n   Environment secrets: ${secrets.join(', ')}.` : ''}
3. \`just promote ${staging}\`, and watch it in the Actions tab.

If something's missing, the deploy's first step says what.${usesServer(ctx) ? ' Until an environment has its `DOMAIN`, deploys leave the server out, with a note in the run saying so.' : ''}
`;
}

export function deployDoc(ctx: Context): {
	file: string;
	title: string;
	summary: string;
	body: string;
} {
	const name = ctx.answers.name;
	const api = ctx.backends[0];
	const [staging = 'staging', production = 'production'] = deployBranches(ctx);
	const where = [
		...(api ? [`| \`${appDir(api)}/\` | your server |`] : []),
		...frontends(ctx).map(
			({ app, host }) =>
				`| \`${appDir(app)}/\` | ${{ server: 'your server', vercel: 'Vercel', cloudflare: 'Cloudflare' }[host]} |`,
		),
	];
	const serverRows = usesServer(ctx)
		? `| Read the logs | on the server: \`docker logs -f ${name}-${staging}-${api?.name ?? serverFrontends(ctx)[0]!.name}-1\` |
| See what runs | on the server: \`docker compose -p ${name}-${staging} ps\` |
`
		: '';
	return {
		file: 'deploy.md',
		title: 'Deploying',
		summary: `how ${staging} and ${production} get deployed, and setting things up`,
		body: `
Merging into \`${staging}\` or \`${production}\` deploys it, usually with \`just promote ${staging}\`, through the
[Deploy workflow](../.github/workflows/deploy.yml):

| App | Runs on |
|---|---|
${where.join('\n')}
${usesServer(ctx) ? serverDocs(ctx, staging, production) : ''}${platformDocs(ctx)}${environmentSettings(ctx, staging)}${frontends(ctx).length > 0 ? `\n${securityHeadersDoc(Boolean(api))}` : ''}
## Day to day

| You want to | Do |
|---|---|
| Deploy | \`just promote ${staging}\`, later \`just promote ${production}\` |
| Use changed secrets | \`just secrets-push ${staging}\`, then in the Actions tab: Deploy → **Run workflow** on \`${staging}\` |
| Roll back | re-run an earlier successful Deploy run: it deploys the code of that run |
${serverRows}${
			api
				? `
A deploy replaces the API container, so it's unreachable for a few seconds. Migrations run first: if they fail,
the deploy stops and the running version stays.
`
				: ''
		}${api ? backupDocs(ctx, production) : ''}`,
	};
}
