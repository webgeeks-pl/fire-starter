import type { Context } from '../context.ts';
import { serverDockerfiles } from './deploy.ts';
import { images } from '../versions.ts';
import { usesConfigJson } from './frontend.ts';
import { appDir } from '../model.ts';

// Pinned to commit SHAs: a tag can be moved to different code, a SHA can't.
export const actions = {
	checkout: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
	setupNode: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0',
	setupDotnet: 'actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73 # v6.1.0',
	setupPnpm: 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1',
	setupBun: 'oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
	setupJust: 'extractions/setup-just@53165ef7e734c5c07cb06b3c8e7b647c5aa16db3 # v4.0.0',
	cache: 'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0',
	uploadArtifact: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2',
	githubScript: 'actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3 # v9.0.0',
} as const;

export function ci(ctx: Context): void {
	if (!ctx.answers.extras.ci) {
		return;
	}
	ctx.project.addFile('.github/workflows/ci.yml', ciWorkflow(ctx));
	ctx.project.addFile('.github/workflows/vulnerabilities.yml', vulnerabilityWorkflow(ctx));
}

/** The e2e job's databases. Locally their connection strings come from User Secrets; CI has none, so they're set here. */
function e2eServices(ctx: Context): string {
	const snake = ctx.vars['projectSnake'];
	const services: string[] = [];
	const env: string[] = [];
	if (ctx.sql === 'postgres') {
		services.push(`      db:
        image: ${images.postgres}
        env:
          POSTGRES_PASSWORD: ci
          POSTGRES_DB: ${snake}
        ports: ['5432:5432']
        options: >-
          --health-cmd pg_isready --health-interval 5s --health-timeout 3s --health-retries 10`);
		env.push(
			`ConnectionStrings__Default: Host=localhost;Database=${snake};Username=postgres;Password=ci`,
		);
	}
	if (ctx.sql === 'sqlserver') {
		services.push(`      db:
        image: ${images.sqlserver}
        env:
          ACCEPT_EULA: 'Y'
          MSSQL_SA_PASSWORD: Ci-password-1
        ports: ['1433:1433']
        options: >-
          --health-cmd "/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P Ci-password-1 -Q 'SELECT 1' -b -o /dev/null"
          --health-interval 5s --health-timeout 5s --health-retries 30 --health-start-period 30s`);
		env.push(
			`ConnectionStrings__Default: Server=localhost,1433;Database=${snake};User Id=sa;Password=Ci-password-1;TrustServerCertificate=True`,
		);
	}
	if (ctx.sql === 'sqlite') {
		env.push(`ConnectionStrings__Default: Data Source=${snake}.db`);
	}
	if (ctx.auth === 'oidc' && ctx.frontends.some((app) => app.framework === 'next')) {
		// Encrypts the session cookie of a throwaway CI run; real environments get a random one from team-secrets.
		env.push('SESSION_SECRET: ci-only-not-a-secret');
	}
	// No Redis in CI: without its connection string the API caches in memory, which is enough for the e2e tests.
	const servicesYaml = services.length > 0 ? `\n    services:\n${services.join('\n')}` : '';
	const envYaml =
		env.length > 0
			? `\n    env:\n      # Locally these come from User Secrets; CI has no secrets to sync, so they're set here.\n${env.map((line) => `      ${line}`).join('\n')}`
			: '';
	return servicesYaml + envYaml;
}

/** The local Keycloak for sign-in, from compose.yaml (CI service containers can't mount its realm file). */
function startKeycloak(ctx: Context): string {
	if (ctx.auth !== 'oidc') {
		return '';
	}
	// Compose checks every required variable in the file, even for services it doesn't start.
	const env = ['KEYCLOAK_ADMIN_PASSWORD: ci'];
	if (ctx.sql === 'postgres') {
		env.push('POSTGRES_PASSWORD: ci');
	}
	if (ctx.sql === 'sqlserver') {
		env.push('MSSQL_SA_PASSWORD: Ci-password-1');
	}
	if (ctx.hasRedis) {
		env.push('REDIS_PASSWORD: ci');
	}
	return `      - name: Start Keycloak
        run: docker compose up -d --wait keycloak
        env:
${env.map((line) => `          ${line}`).join('\n')}
`;
}

/** Checks out and installs everything. Deploy jobs that build only a frontend skip just and .NET. */
export function setupSteps(ctx: Context, indent: string, frontendOnly = false): string {
	const steps = [`- uses: ${actions.checkout}`];
	if (!frontendOnly) {
		steps.push(`- uses: ${actions.setupJust}`);
	}
	const dotnet = ctx.hasCsharp && !frontendOnly;
	if (dotnet) {
		steps.push(`- uses: ${actions.setupDotnet}
  with:
    global-json-file: global.json`);
		steps.push(`- uses: ${actions.cache}
  with:
    path: ~/.nuget/packages
    key: nuget-\${{ hashFiles('**/*.csproj', '**/Directory.Build.props') }}
    restore-keys: nuget-`);
	}
	if (ctx.hasJs) {
		const pm = ctx.pm.name;
		if (pm === 'pnpm') {
			steps.push(`- uses: ${actions.setupPnpm}`);
		}
		if (pm === 'yarn') {
			// Before setup-node: its cache step asks Yarn where the cache is.
			steps.push('- run: corepack enable');
		}
		// Bun only installs; Node runs the apps, as it does in production.
		steps.push(`- uses: ${actions.setupNode}
  with:
    node-version: 24${pm === 'bun' ? '' : `\n    cache: ${pm}`}`);
		if (pm === 'bun') {
			steps.push(`- uses: ${actions.setupBun}
  with:
    bun-version-file: package.json`);
			steps.push(`- uses: ${actions.cache}
  with:
    path: ~/.bun/install/cache
    key: bun-\${{ hashFiles('bun.lock') }}
    restore-keys: bun-`);
		}
		steps.push(`- run: ${ctx.pm.ciInstall}`);
	}
	if (ctx.wordpress && !frontendOnly) {
		steps.push(
			'- run: docker compose run --rm tools composer install --no-interaction --no-progress',
		);
	}
	if (dotnet) {
		steps.push(
			ctx.hasDatabase
				? `- run: dotnet tool restore\n- run: dotnet restore ${ctx.csharp.solution}`
				: `- run: dotnet restore ${ctx.csharp.solution}`,
		);
	}
	return steps
		.flatMap((step) => step.split('\n'))
		.map((line) => indent + line)
		.join('\n');
}

function ciWorkflow(ctx: Context): string {
	const branches = ctx.answers.branches.join(', ');
	const testsNote =
		ctx.hasCsharp && ctx.answers.extras.tests
			? ' (the API tests start their own database in Docker)'
			: '';
	let yaml = `name: CI

# Pull requests only, to save Actions minutes: staging and production change only through promotion pull requests.
on:
  pull_request:
    branches: [${branches}]
    paths-ignore:
      - 'docs/**'
      - '**/*.md'

# A new push to the same pull request makes the older run pointless.
concurrency:
  group: ci-\${{ github.event.pull_request.number }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  check:
    name: Format, lint, build and test${testsNote}
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
${setupSteps(ctx, '      ')}
      - run: just check
`;

	const web = ctx.frontends[0];
	if (ctx.answers.extras.tests && web) {
		const backend = ctx.backends[0];
		const dbEnv = backend ? e2eServices(ctx) : '';
		yaml += `
  e2e:
    name: End-to-end tests
    runs-on: ubuntu-latest
    timeout-minutes: 20${dbEnv}
    steps:
${setupSteps(ctx, '      ')}
${usesConfigJson(web) ? `      - run: cp ${appDir(web)}/public/config.example.json ${appDir(web)}/public/config.json\n` : ''}      - name: Cache the Playwright browser
        id: playwright-cache
        uses: ${actions.cache}
        with:
          path: ~/.cache/ms-playwright
          key: playwright-\${{ hashFiles('${ctx.pm.lockfile}') }}
      - if: steps.playwright-cache.outputs.cache-hit != 'true'
        run: ${ctx.pm.execIn(web, 'playwright install --with-deps chromium')}
      - if: steps.playwright-cache.outputs.cache-hit == 'true'
        run: ${ctx.pm.execIn(web, 'playwright install-deps chromium')}
${startKeycloak(ctx)}      - run: just test-e2e
        env:
          CI: true
      - if: failure()
        uses: ${actions.uploadArtifact}
        with:
          name: playwright-report
          path: ${appDir(web)}/playwright-report
          retention-days: 7
`;
	}
	const dockerfiles = serverDockerfiles(ctx);
	if (dockerfiles.length > 0) {
		const [dev] = ctx.answers.branches;
		yaml += `
  image:
    # Only on promotions: a Dockerfile that stopped building would otherwise first fail on the server.
    if: github.base_ref != '${dev}'
    name: Deploy images build
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: ${actions.checkout}
${dockerfiles.map((file) => `      - run: docker build --file ${file} .`).join('\n')}
`;
	}
	return yaml;
}

function vulnerabilityWorkflow(ctx: Context): string {
	const scans: string[] = [];
	if (ctx.hasCsharp) {
		scans.push(`          dotnet list ${ctx.csharp.solution} package --vulnerable --include-transitive > dotnet.txt 2>&1 || true
          {
            echo '### .NET'
            if grep -q 'has the following vulnerable packages' dotnet.txt; then
              echo '\`\`\`'; grep -E '^\\s+[>|]|has the following' dotnet.txt; echo '\`\`\`'
              found=1
            else
              echo 'Nothing found.'
            fi
          } >> report.md`);
	}
	if (ctx.wordpress) {
		scans.push(`          {
            echo '### PHP tools'
            if ! docker compose run --rm -T tools composer audit > php.txt 2>&1; then
              echo '\`\`\`'; head -c 50000 php.txt; echo '\`\`\`'
              found=1
            else
              echo 'Nothing found.'
            fi
          } >> report.md`);
	}
	if (ctx.hasJs) {
		scans.push(`          {
            echo '### JavaScript'
            if ! ${ctx.pm.audit} > js.txt 2>&1; then
              echo '\`\`\`'; head -c 50000 js.txt; echo '\`\`\`'
              found=1
            else
              echo 'Nothing found.'
            fi
          } >> report.md`);
	}

	return `name: Vulnerable dependencies

# Instead of a pull request per package, one issue lists everything that needs updating,
# and closes itself once nothing does. Update with the update-dependencies skill or by hand.
on:
  schedule:
    - cron: '0 6 * * 1'
  workflow_dispatch:

permissions:
  contents: read
  issues: write

jobs:
  scan:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
${setupSteps(ctx, '      ')}
      - name: Scan
        id: scan
        run: |
          found=0
          # shellcheck disable=SC2016 # Markdown code, not a command.
          echo 'Found by the weekly scan. Run \`just audit\` locally for details.' > report.md
${scans.join('\n')}
          echo "found=$found" >> "$GITHUB_OUTPUT"
      - name: Update the issue
        uses: ${actions.githubScript}
        env:
          FOUND: \${{ steps.scan.outputs.found }}
        with:
          script: |
            const fs = require('node:fs');
            const title = 'Vulnerable dependencies';
            const { data: open } = await github.rest.issues.listForRepo({
              ...context.repo, state: 'open', labels: 'vulnerable-dependencies',
            });
            const issue = open[0];
            const body = fs.readFileSync('report.md', 'utf8');
            if (process.env.FOUND === '1') {
              if (issue) {
                await github.rest.issues.update({ ...context.repo, issue_number: issue.number, body });
              } else {
                await github.rest.issues.create({
                  ...context.repo, title, body,
                  labels: ['vulnerable-dependencies'],
                  assignees: [context.repo.owner],
                });
              }
            } else if (issue) {
              await github.rest.issues.update({
                ...context.repo, issue_number: issue.number, state: 'closed', state_reason: 'completed',
              });
            }
`;
}
