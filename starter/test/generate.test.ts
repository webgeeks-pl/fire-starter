import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { defaultAnswers, type FlowEnvironment } from '../src/flow.ts';
import { generate, sortUsings } from '../src/generate.ts';
import {
	type Answers,
	defaultExtras,
	defaultSkillCategories,
	type SkillsCatalog,
	type WordpressOptions,
} from '../src/model.ts';
import { wordpressDefaults } from '../src/wordpress.ts';

const env: FlowEnvironment = { config: {}, checkName: async () => undefined };

function answers(overrides: Partial<Answers> = {}): Answers {
	return { ...defaultAnswers('demo-shop', env), ...overrides };
}

function reactApp(
	styling: 'tailwind' | 'css',
	uiLibrary: 'shadcn' | 'none',
	framework: 'react' | 'next' = 'react',
): Answers['apps'][number] {
	return { kind: 'frontend', framework, name: 'web', options: { styling, uiLibrary } };
}

function astroApp(
	cms: 'sveltia' | 'pages' | 'sanity' | 'none',
	styling: 'tailwind' | 'css',
	uiLibrary: 'daisyui' | 'none',
): Answers['apps'][number] {
	return {
		kind: 'frontend',
		framework: 'astro',
		name: 'web',
		options: { styling, uiLibrary, cms },
	};
}

function wordpressApp(options: Partial<WordpressOptions> = {}): Answers['apps'][number] {
	return {
		kind: 'site',
		framework: 'wordpress',
		name: 'site',
		options: { ...wordpressDefaults, ...options },
	};
}

function aspnetApp(): Answers['apps'][number] {
	return {
		kind: 'backend',
		framework: 'aspnet',
		name: 'api',
		options: { apiStyle: 'controllers', apiUi: 'scalar' },
	};
}

const variants: Record<string, Answers> = {
	'full example': answers(),
	clean: answers({ content: 'clean' }),
	'no database': answers({ databases: [] }),
	'frontend only': answers({
		databases: [],
		apps: [
			{
				kind: 'frontend',
				framework: 'angular',
				name: 'web',
				options: { styling: 'scss', uiLibrary: 'none', rendering: 'spa', i18n: 'none' },
			},
		],
	}),
	'backend only': answers({
		apps: [
			{
				kind: 'backend',
				framework: 'aspnet',
				name: 'api',
				options: { apiStyle: 'minimal', apiUi: 'swagger' },
			},
		],
	}),
	'react with shadcn/ui': answers({ apps: [reactApp('tailwind', 'shadcn'), aspnetApp()] }),
	'react, plain CSS, clean': answers({
		content: 'clean',
		apps: [reactApp('css', 'none'), aspnetApp()],
	}),
	'react only': answers({ databases: [], apps: [reactApp('tailwind', 'none')] }),
	'next.js with shadcn/ui': answers({
		apps: [reactApp('tailwind', 'shadcn', 'next'), aspnetApp()],
	}),
	'sql server and redis': answers({ databases: ['sqlserver', 'redis'] }),
	'sqlite, no docker': answers({ databases: ['sqlite'] }),
	'redis without sql': answers({ databases: ['redis'] }),
	'astro with sveltia and daisyUI': answers({
		databases: [],
		apps: [astroApp('sveltia', 'tailwind', 'daisyui')],
	}),
	'astro with pages cms, plain CSS, clean': answers({
		content: 'clean',
		databases: [],
		apps: [astroApp('pages', 'css', 'none')],
	}),
	'astro with sanity, next to an API': answers({
		apps: [astroApp('sanity', 'tailwind', 'none'), aspnetApp()],
	}),
	'next.js, plain CSS, alone': answers({
		databases: [],
		apps: [reactApp('css', 'none', 'next')],
	}),
	'angular with keycloak': answers({ auth: 'oidc' }),
	'angular with supabase': answers({ auth: 'supabase', databases: ['sqlite'] }),
	'react with keycloak, minimal API': answers({
		auth: 'oidc',
		apps: [
			reactApp('css', 'none'),
			{
				kind: 'backend',
				framework: 'aspnet',
				name: 'api',
				options: { apiStyle: 'minimal', apiUi: 'scalar' },
			},
		],
	}),
	'react with supabase': answers({
		auth: 'supabase',
		apps: [reactApp('tailwind', 'shadcn'), aspnetApp()],
	}),
	'next.js with keycloak': answers({
		auth: 'oidc',
		apps: [reactApp('tailwind', 'shadcn', 'next'), aspnetApp()],
	}),
	'next.js with supabase, clean': answers({
		auth: 'supabase',
		content: 'clean',
		apps: [reactApp('css', 'none', 'next'), aspnetApp()],
	}),
	'sign-in without an API': answers({
		auth: 'oidc',
		databases: [],
		apps: [reactApp('css', 'none')],
	}),
	'npm, with react and the contract': answers({
		packageManager: 'npm',
		apps: [reactApp('tailwind', 'shadcn'), aspnetApp()],
	}),
	'yarn, angular': answers({ packageManager: 'yarn' }),
	'bun, next.js with keycloak': answers({
		packageManager: 'bun',
		auth: 'oidc',
		apps: [reactApp('tailwind', 'none', 'next'), aspnetApp()],
	}),
	'react and next.js together, both with shadcn/ui': answers({
		apps: [
			reactApp('tailwind', 'shadcn'),
			{ ...reactApp('tailwind', 'shadcn', 'next'), name: 'site' },
			aspnetApp(),
		],
	}),
	'angular without a component library': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'angular',
				name: 'web',
				options: { styling: 'tailwind', uiLibrary: 'none', rendering: 'spa', i18n: 'none' },
			},
			aspnetApp(),
		],
	}),
	'angular with spartan ui': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'angular',
				name: 'web',
				options: {
					styling: 'tailwind',
					uiLibrary: 'spartan',
					rendering: 'spa',
					i18n: 'none',
				},
			},
			aspnetApp(),
		],
	}),
	'sqlite, deployed': answers({ databases: ['sqlite'] }),
	'sql server and redis, deployed': answers({ databases: ['sqlserver', 'redis'] }),
	'managed database': answers({ hosting: { database: 'managed', frontends: {} } }),
	'web on vercel': answers({ hosting: { database: 'server', frontends: { web: 'vercel' } } }),
	'web on cloudflare': answers({
		hosting: { database: 'server', frontends: { web: 'cloudflare' } },
	}),
	'two sites on the server': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'angular',
				name: 'web',
				options: { styling: 'tailwind', uiLibrary: 'none', rendering: 'spa', i18n: 'none' },
			},
			{
				kind: 'frontend',
				framework: 'astro',
				name: 'site',
				options: { styling: 'tailwind', uiLibrary: 'none', cms: 'none' },
			},
			aspnetApp(),
		],
	}),
	'next on the server with an API': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'next',
				name: 'shop',
				options: { styling: 'tailwind', uiLibrary: 'shadcn' },
			},
			aspnetApp(),
		],
		auth: 'oidc',
	}),
	'next on vercel': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'next',
				name: 'shop',
				options: { styling: 'tailwind', uiLibrary: 'shadcn' },
			},
			aspnetApp(),
		],
		hosting: { database: 'server', frontends: { shop: 'vercel' } },
	}),
	'astro site alone': answers({
		apps: [
			{
				kind: 'frontend',
				framework: 'astro',
				name: 'site',
				options: { styling: 'tailwind', uiLibrary: 'none', cms: 'sanity' },
			},
		],
		databases: [],
	}),
	'no extras': answers({
		extras: { tests: false, hooks: false, ci: false, deploy: false, vscode: false, ai: false },
	}),
	'wordpress shop with react': answers({
		apps: [wordpressApp({ react: true })],
		databases: [],
		extras: { ...defaultExtras, tests: false },
		skills: { repoUrl: 'https://example.com/skills.git', commit: 'abc', categories: [] },
	}),
	'wordpress site, clean': answers({
		content: 'clean',
		apps: [wordpressApp({ shop: false, features: ['seo', 'payments'] })],
		databases: [],
		extras: { ...defaultExtras, tests: false },
	}),
	'wordpress shop on a bought theme': answers({
		apps: [
			wordpressApp({
				parentTheme: 'flatsome',
				parentThemeFrom: 'https://themeforest.net/downloads',
			}),
		],
		databases: [],
	}),
};

describe.each(Object.entries(variants))('%s', (_, input) => {
	const files = generate(input).render();

	it('leaves no template placeholders behind', () => {
		for (const [path, content] of files) {
			// PHP's own __DIR__ and friends look the same.
			expect(content, path).not.toMatch(/<%=|__(?!DIR__|FILE__)\w+__/);
			expect(path).not.toMatch(/_dot_|__\w+__/);
		}
	});

	it('writes valid YAML', () => {
		for (const [path, content] of files) {
			if (path.endsWith('.yml') || path.endsWith('.yaml')) {
				expect(() => parseYaml(content), path).not.toThrow();
			}
		}
	});

	// A ": " inside an unquoted list item makes it a map, which is valid YAML but not what compose accepts.
	it('writes compose files whose lists hold only strings', () => {
		for (const [path, content] of files) {
			if (!path.endsWith('compose.yaml')) {
				continue;
			}
			const services = parseYaml(content, { merge: true }).services ?? {};
			for (const [name, service] of Object.entries<Record<string, unknown>>(services)) {
				for (const key of ['command', 'entrypoint', 'labels', 'ports', 'volumes']) {
					const list = service[key];
					if (Array.isArray(list)) {
						for (const item of list) {
							expect(
								typeof item,
								`${path} ${name}.${key}: ${JSON.stringify(item)}`,
							).toBe('string');
						}
					}
				}
			}
		}
	});

	it('keeps every app in apps/, and points there', () => {
		for (const app of input.apps) {
			// Route("api/…") is a URL in C#, not a folder.
			const outside = new RegExp(`(^|[^\\w./@-])(?<!Route\\(")${app.name}/`);
			for (const [path, content] of files) {
				expect(path).not.toMatch(new RegExp(`^${app.name}/`));
				expect(content, path).not.toMatch(outside);
			}
		}
	});

	it('writes valid JSON', () => {
		for (const [path, content] of files) {
			if (path.endsWith('.json') && !path.includes('tsconfig')) {
				expect(() => JSON.parse(content), path).not.toThrow();
			}
		}
	});

	it('only references just recipes that exist', () => {
		const justfile = files.get('justfile')!;
		const defined = new Set(
			[...justfile.matchAll(/^([a-z][\w-]*)(?: [^:\n]*)?:/gm)].map((match) => match[1]),
		);
		for (const [, deps] of justfile.matchAll(/^[a-z][\w-]*(?: [^:\n]*)?: ([\w -]+)$/gm)) {
			for (const dep of deps!.split(' ').filter(Boolean)) {
				expect(defined, `dependency ${dep}`).toContain(dep);
			}
		}
	});

	it("doesn't contain personal or team details", () => {
		for (const [path, content] of files) {
			expect(content, path).not.toMatch(/@gmail\.com|team-secrets\.git/i);
		}
	});
});

describe('optional parts', () => {
	it('adds the contract only with C# and a frontend', () => {
		expect(
			generate(variants['full example']!).render().has('libs/api-client/package.json'),
		).toBe(true);
		expect(
			generate(variants['frontend only']!).render().has('libs/api-client/package.json'),
		).toBe(false);
		expect(
			generate(variants['backend only']!).render().has('libs/api-client/package.json'),
		).toBe(false);
	});

	it('leaves out everything that an unticked extra adds', () => {
		const paths = [...generate(variants['no extras']!).render().keys()];
		expect(
			paths.filter((path) =>
				/^(\.githooks|\.github|\.vscode|\.run|\.claude)\/|^AGENTS\.md$/.test(path),
			),
		).toEqual([]);
		expect(paths.some((path) => path.includes('/tests/'))).toBe(false);
	});

	it('marks hooks and the geek launcher executable', () => {
		const project = generate(variants['full example']!);
		expect([...project.executables].sort()).toEqual([
			'.githooks/commit-msg',
			'.githooks/pre-commit',
			'.githooks/pre-push',
			'geek',
		]);
	});
});

describe('react', () => {
	const withShadcn = generate(variants['react with shadcn/ui']!).render();
	const plain = generate(variants['react, plain CSS, clean']!).render();
	const alone = generate(variants['react only']!).render();

	it('copies shadcn/ui components only when chosen', () => {
		expect(withShadcn.has('apps/web/src/components/ui/button.tsx')).toBe(true);
		expect(withShadcn.get('apps/web/package.json')).toContain('radix-ui');
		expect(plain.has('apps/web/src/components/ui/button.tsx')).toBe(false);
		expect(plain.get('apps/web/package.json')).not.toContain('tailwindcss');
	});

	it('uses the Angular parser only for Angular templates', () => {
		expect(withShadcn.get('.prettierrc')).not.toContain('angular');
	});

	it('calls the API only when there is one', () => {
		expect(withShadcn.has('apps/web/src/app/api-client.ts')).toBe(true);
		expect(alone.has('apps/web/src/app/api-client.ts')).toBe(false);
		expect(alone.get('apps/web/vite.config.ts')).not.toContain('proxy');
		expect(alone.get('apps/web/package.json')).not.toContain('@tanstack/react-query');
	});

	it('lints .tsx files in the pre-commit hook', () => {
		expect(withShadcn.get('.githooks/pre-commit.d/40-eslint-web')).toContain('ts|tsx');
	});

	it('leaves out the Angular MCP server', () => {
		expect(withShadcn.get('.mcp.json')).not.toContain('angular-cli');
	});
});

describe('next.js', () => {
	const full = generate(variants['next.js with shadcn/ui']!).render();
	const alone = generate(variants['next.js, plain CSS, alone']!).render();

	it('syncs settings to .env.local instead of config.json', () => {
		const geek = JSON.parse(full.get('geek.json')!) as {
			secrets: { targets: Record<string, unknown> };
		};
		expect(geek.secrets.targets['web']).toMatchObject({
			type: 'dotenv',
			path: 'apps/web/.env.local',
		});
		expect(full.has('apps/web/public/config.example.json')).toBe(false);
		expect(full.get('.github/workflows/ci.yml')).not.toContain('config.json');
	});

	it('forwards /api to the API only when there is one', () => {
		expect(full.get('apps/web/next.config.ts')).toContain('rewrites');
		expect(alone.get('apps/web/next.config.ts')).not.toContain('rewrites');
	});

	it('keeps next dev from writing its own AGENTS.md, and says the same in ours', () => {
		const files = generate(variants['next.js with shadcn/ui']!).render();
		expect(files.get('apps/web/next.config.ts')).toContain('agentRules: false');
		expect(files.get('AGENTS.md')).toContain('apps/web/node_modules/next/dist/docs/');
	});

	it('starts the dev server, not the production one', () => {
		expect(full.get('geek.json')).toContain('pnpm --filter web dev');
		expect(full.get('apps/web/playwright.config.ts')).toContain("command: 'pnpm dev'");
	});

	it('marks shadcn/ui for server components', () => {
		expect(JSON.parse(full.get('apps/web/components.json')!)).toMatchObject({ rsc: true });
	});
});

describe('databases', () => {
	const sqlserver = generate(variants['sql server and redis']!).render();
	const sqlite = generate(variants['sqlite, no docker']!).render();
	const redis = generate(variants['redis without sql']!).render();
	const api = (files: Map<string, string>, suffix: string) =>
		[...files.entries()].find(([path]) => path.endsWith(suffix))?.[1] ?? '';

	it('uses the chosen EF provider', () => {
		expect(api(sqlserver, 'Program.cs')).toContain('options.UseSqlServer(connectionString)');
		expect(api(sqlserver, 'Api.csproj')).toContain('Microsoft.EntityFrameworkCore.SqlServer');
		expect(api(sqlite, 'Program.cs')).toContain('options.UseSqlite(connectionString)');
	});

	it('runs only Docker-based services in compose', () => {
		expect(sqlserver.get('compose.yaml')).toContain('mssql/server');
		expect(sqlserver.get('compose.yaml')).toContain('redis:');
		expect(sqlite.has('compose.yaml')).toBe(false);
		expect(redis.get('compose.yaml')).not.toContain('  db:');
	});

	it('tests SQLite without Testcontainers', () => {
		expect(api(sqlite, 'Tests.csproj')).not.toContain('Testcontainers');
		expect(api(sqlserver, 'Tests.csproj')).toContain('Testcontainers.MsSql');
	});

	it('falls back to an in-memory cache without Redis', () => {
		expect(api(redis, 'Program.cs')).toContain('AddDistributedMemoryCache');
		expect(api(redis, 'Program.cs')).not.toContain('AddDbContext');
	});

	it('gitignores SQLite files', () => {
		expect(sqlite.get('.gitignore')).toContain('*.db');
	});
});

describe('auth', () => {
	const render = (name: string) => generate(variants[name]!).render();
	const find = (files: Map<string, string>, suffix: string) =>
		[...files.entries()].find(([path]) => path.endsWith(suffix))?.[1] ?? '';
	const ngOidc = render('angular with keycloak');
	const reactSupabase = render('react with supabase');
	const reactMinimal = render('react with keycloak, minimal API');
	const nextOidc = render('next.js with keycloak');
	const nextSupabase = render('next.js with supabase, clean');
	const none = render('full example');

	it('only checks tokens when sign-in is on', () => {
		expect(find(ngOidc, 'Program.cs')).toContain('AddJwtBearer');
		expect(find(ngOidc, 'Program.cs')).toContain('app.UseAuthentication();');
		expect(find(none, 'Program.cs')).not.toContain('AddJwtBearer');
		expect(find(none, 'ProductsController.cs')).not.toContain('Authorize');
	});

	it('lets anyone read products but not change them', () => {
		const controller = find(ngOidc, 'ProductsController.cs');
		expect(controller).toContain('[HttpPost, Authorize]');
		expect(controller).toMatch(/\[HttpGet\]/);
		expect(find(reactMinimal, 'ProductEndpoints.cs')).toContain('.RequireAuthorization()');
	});

	it('runs Keycloak with the realm only for OpenID Connect', () => {
		expect(ngOidc.get('compose.yaml')).toContain('keycloak:');
		expect(JSON.parse(ngOidc.get('keycloak/realm.json')!).realm).toBe('demo-shop');
		expect(reactSupabase.get('compose.yaml') ?? '').not.toContain('keycloak');
		expect(reactSupabase.has('keycloak/realm.json')).toBe(false);
	});

	it('validates Supabase tokens against the project keys', () => {
		expect(find(reactSupabase, 'Program.cs')).toContain('Supabase:Url');
		expect(find(reactSupabase, 'SupabaseKeys.cs')).toContain('JsonWebKeySet');
	});

	it('signs in in the browser for single-page apps', () => {
		expect(reactSupabase.get('apps/web/package.json')).toContain('@supabase/supabase-js');
		expect(reactSupabase.has('apps/web/src/app/features/sign-in/sign-in-page.tsx')).toBe(true);
		expect(reactSupabase.get('apps/web/src/app/api-client.ts')).toContain('Authorization');
		expect(JSON.parse(ngOidc.get('apps/web/public/config.example.json')!).auth.clientId).toBe(
			'demo-shop-web',
		);
	});

	it('keeps tokens on the server in Next.js', () => {
		expect(nextOidc.has('apps/web/src/app/api/[...path]/route.ts')).toBe(true);
		expect(nextOidc.get('apps/web/next.config.ts')).not.toContain('rewrites');
		expect(nextOidc.get('apps/web/src/proxy.ts')).toContain('refreshSession');
		expect(nextOidc.get('apps/web/.env.example')).toContain('SESSION_SECRET=');
		expect(nextSupabase.get('apps/web/src/proxy.ts')).toContain('getClaims');
		// No example in a clean project, so no pages to guard.
		expect(nextSupabase.get('apps/web/src/proxy.ts')).toContain('signInFirst: RegExp[] = []');
	});

	it('documents sign-in', () => {
		expect(ngOidc.get('docs/auth.md')).toContain('alice');
		expect(reactSupabase.get('docs/auth.md')).toContain('publishable');
		expect(none.has('docs/auth.md')).toBe(false);
	});

	it('leaves sign-in out without an API to protect', () => {
		const files = render('sign-in without an API');
		expect(files.get('apps/web/package.json')).not.toContain('oidc-client-ts');
		expect(files.has('docs/auth.md')).toBe(false);
	});
});

describe('git workflow doc', () => {
	it('follows the branches the project has', () => {
		const three = generate(answers()).render().get('docs/git-workflow.md')!;
		expect(three).toContain('feature/x ──▶ dev ──▶ staging ──▶ production');
		expect(three).toContain('`just promote staging` and\n  `just promote production`');

		const two = generate(answers({ branches: ['dev', 'production'] }))
			.render()
			.get('docs/git-workflow.md')!;
		expect(two).toContain('feature/x ──▶ dev ──▶ production\n');
		expect(two).toContain('`just promote production`\n  opens a pull request');
		expect(two).not.toContain('undefined');
	});
});

describe('package managers', () => {
	const render = (name: string) => generate(variants[name]!).render();
	const pnpm = render('full example');
	const npm = render('npm, with react and the contract');
	const yarn = render('yarn, angular');
	const bun = render('bun, next.js with keycloak');
	const pkg = (files: Map<string, string>) => JSON.parse(files.get('package.json')!);

	it('declares workspaces the way each one reads them', () => {
		expect(pnpm.get('pnpm-workspace.yaml')).toContain('- apps/web');
		expect(pkg(npm).workspaces).toEqual(['apps/web', 'libs/*']);
		expect(npm.has('pnpm-workspace.yaml')).toBe(false);
		expect(yarn.get('.yarnrc.yml')).toContain('nodeLinker: node-modules');
	});

	it('links the API client with a version npm understands', () => {
		expect(npm.get('apps/web/package.json')).toContain('"@demo-shop/api-client": "*"');
		expect(yarn.get('apps/web/package.json')).toContain(
			'"@demo-shop/api-client": "workspace:*"',
		);
	});

	it('switches the hooks on after install, which Yarn only runs as postinstall', () => {
		expect(pkg(pnpm).scripts.prepare).toContain('core.hooksPath');
		expect(pkg(yarn).scripts.postinstall).toContain('core.hooksPath');
		expect(pkg(yarn).scripts.prepare).toBeUndefined();
	});

	it('pins the package manager where corepack can', () => {
		expect(pkg(yarn).packageManager).toMatch(/^yarn@4\./);
		expect(pkg(npm).packageManager).toBeUndefined();
	});

	it('runs every recipe and CI step with the chosen one', () => {
		for (const [files, name] of [
			[npm, 'npm'],
			[yarn, 'yarn'],
			[bun, 'bun'],
		] as const) {
			expect(files.get('justfile'), name).not.toContain('pnpm');
			expect(files.get('.github/workflows/ci.yml'), name).not.toContain('pnpm');
			expect(files.get('.githooks/pre-commit.d/30-prettier'), name).not.toContain('pnpm');
			expect(JSON.parse(files.get('geek.json')!).packageManager).toBe(name);
		}
		expect(npm.get('justfile')).toContain('npm run build -w apps/web');
		expect(bun.get('.github/workflows/ci.yml')).toContain('oven-sh/setup-bun');
		expect(yarn.get('apps/web/angular.json')).toContain('"packageManager": "yarn"');
	});
});

describe('several frontends', () => {
	const files = generate(variants['react and next.js together, both with shadcn/ui']!).render();

	it("runs every app's end-to-end tests from one recipe", () => {
		const recipe = files.get('justfile')!.split('\ntest-e2e:')[1]!.split('\n\n')[0]!;
		expect(recipe).toContain('--filter web e2e');
		expect(recipe).toContain('--filter site e2e');
	});

	it('gives each app its own tool recipes', () => {
		expect(files.get('justfile')).toMatch(/^shadcn \*args:/m);
		expect(files.get('justfile')).toMatch(/^shadcn-site \*args:/m);
	});
});

describe('deploying', () => {
	const server = generate(variants['full example']!).render();
	const managed = generate(variants['managed database']!).render();
	const sqlite = generate(variants['sqlite, deployed']!).render();
	const none = generate(variants['no extras']!).render();
	const compose = (files: Map<string, string>) =>
		parseYaml(files.get('deploy/compose.yaml')!, { merge: true });

	it('builds the API and runs it with its database behind the proxy', () => {
		expect(server.get('apps/api/Dockerfile')).toContain('dotnet ef migrations bundle');
		const services = compose(server).services;
		expect(Object.keys(services).sort()).toEqual(['api', 'backup', 'db', 'migrate', 'web']);
		expect(services.migrate.profiles).toEqual(['migrate']);
		expect(services.api.depends_on.migrate).toBeUndefined();
		expect(services.api.environment.ConnectionStrings__Default).toContain('Host=db');
		expect(services.api.labels).toContain(
			'traefik.http.routers.demo-shop-${ENVIRONMENT}-api.rule=Host(`${DOMAIN:?}`) && (PathPrefix(`/api`) || Path(`/health`))',
		);
	});

	it('hands the API its secrets without writing them to disk', () => {
		expect(compose(server).secrets.api.environment).toBe('API_SECRETS');
		expect(server.get('apps/api/src/DemoShop.Api/Program.cs')).toContain('/run/secrets/api');
	});

	it('deploys staging and production on their own runners', () => {
		const workflow = parseYaml(server.get('.github/workflows/deploy.yml')!);
		expect(workflow.on.push.branches).toEqual(['staging', 'production']);
		expect(workflow.jobs.server['runs-on']).toEqual([
			'self-hosted',
			'demo-shop-${{ github.ref_name }}',
		]);
		expect(workflow.jobs.server.env.POSTGRES_PASSWORD).toContain('COMPOSE_SECRETS');
		// Migrations run before anything is replaced, so a failure leaves the running version alone.
		expect(workflow.jobs.server.steps.map((step: { name?: string }) => step.name)).toEqual([
			undefined,
			'Build',
			'Migrate',
			'Start',
			'Check it answers',
			'Clean up',
		]);
	});

	it("skips the server for an environment that isn't set up, instead of waiting a day for its runner", () => {
		const jobs = parseYaml(server.get('.github/workflows/deploy.yml')!).jobs;
		expect(jobs.settings['runs-on']).toBe('ubuntu-latest');
		expect(jobs.settings.steps[0].run).toContain('if [ -z "$DOMAIN" ]; then');
		expect(jobs.server.needs).toBe('settings');
		expect(jobs.server.if).toBe("needs.settings.outputs.ready == 'true'");
		expect(jobs.server.steps.at(-1).run).toContain(
			'docker builder prune --force --max-used-space 10gb',
		);
	});

	it('uses the Postgres user and database from the secrets, if set', () => {
		const files = compose(server);
		expect(files.services.db.environment.POSTGRES_USER).toBe('${POSTGRES_USER:-postgres}');
		expect(files.services.api.environment.ConnectionStrings__Default).toContain(
			'Username=${POSTGRES_USER:-postgres}',
		);
		const jobs = parseYaml(server.get('.github/workflows/deploy.yml')!).jobs;
		expect(jobs.server.env.POSTGRES_DB).toContain('COMPOSE_SECRETS');
	});

	it('leaves a managed database out', () => {
		const services = compose(managed).services;
		expect(Object.keys(services).sort()).toEqual(['api', 'migrate', 'web']);
		expect(services.api.environment.ConnectionStrings__Default).toBeUndefined();
		expect(managed.get('.github/workflows/deploy.yml')).not.toContain('POSTGRES_PASSWORD');
	});

	it('keeps SQLite in a volume', () => {
		const services = compose(sqlite).services;
		expect(services.api.volumes).toEqual(['data:/data']);
		expect(services.api.environment.ConnectionStrings__Default).toBe(
			'Data Source=/data/demo_shop.db',
		);
	});

	it('is optional', () => {
		expect(none.has('deploy/compose.yaml')).toBe(false);
		expect(none.get('apps/api/src/DemoShop.Api/Program.cs')).not.toContain('/run/secrets');
	});
});

describe('deploying frontends', () => {
	const workflow = (files: Map<string, string>) =>
		parseYaml(files.get('.github/workflows/deploy.yml')!);
	const compose = (files: Map<string, string>) =>
		parseYaml(files.get('deploy/compose.yaml')!, { merge: true });

	it('serves an app on the server next to the API, with its settings as config.json', () => {
		const files = generate(variants['full example']!).render();
		const web = compose(files).services.web;
		expect(web.secrets).toEqual([{ source: 'web', target: '/srv/config.json' }]);
		expect(web.labels).toContain(
			'traefik.http.routers.demo-shop-${ENVIRONMENT}-web.rule=Host(`${DOMAIN:?}`)',
		);
		expect(files.get('apps/web/Dockerfile')).toContain(
			'COPY --from=build /src/apps/web/dist/web/browser /srv',
		);
		expect(files.get('apps/web/Caddyfile')).toContain('try_files {path} /index.html');
		expect(Object.keys(workflow(files).jobs)).toEqual(['settings', 'server']);
	});

	it('deploys to Vercel from GitHub Actions, passing /api on to the server', () => {
		const files = generate(variants['web on vercel']!).render();
		const jobs = workflow(files).jobs;
		expect(Object.keys(jobs)).toEqual(['settings', 'server', 'web']);
		expect(compose(files).services.web).toBeUndefined();
		const steps = JSON.stringify(jobs.web.steps);
		expect(steps).toContain('vercel@');
		expect(steps).toContain('vercel@68.5.0 deploy --prebuilt --prod');
		expect(steps).toContain('$API_URL/api/:path*');
		// Angular builds one folder deeper than Vercel's Angular preset looks.
		expect(steps).toContain('\\"outputDirectory\\": \\"dist/web/browser\\"');
		expect(steps).toContain('{\\"rootDirectory\\": \\"apps/web\\"}');
		expect(jobs.web.env.VERCEL_PROJECT_ID).toBe('${{ vars.WEB_VERCEL_PROJECT_ID }}');
	});

	it('deploys to Cloudflare with a Worker that passes /api on', () => {
		const files = generate(variants['web on cloudflare']!).render();
		const steps = JSON.stringify(workflow(files).jobs.web.steps);
		expect(steps).toContain(
			'--name \\"demo-shop-web-$ENVIRONMENT\\" --var \\"API_URL:$API_URL\\"',
		);
		expect(files.get('apps/web/wrangler.jsonc')).toContain('"run_worker_first": ["/api/*"]');
		expect(files.get('apps/web/cloudflare/worker.js')).toContain('env.API_URL');
	});

	it('gives a second site on the server its own domain, and the API answers on both', () => {
		const files = generate(variants['two sites on the server']!).render();
		const services = compose(files).services;
		expect(services.site.labels).toContain(
			'traefik.http.routers.demo-shop-${ENVIRONMENT}-site.rule=Host(`${SITE_DOMAIN:?}`)',
		);
		expect(services.api.labels.join()).toContain(
			'(Host(`${DOMAIN:?}`) || Host(`${SITE_DOMAIN:?}`))',
		);
		expect(services.site.build.secrets).toEqual(['site']);
		expect(files.get('apps/site/Dockerfile')).toContain(
			'node deploy/env-file.mjs /run/secrets/site',
		);
	});

	it('runs Next.js as a standalone server with its own domain, passing /api on itself', () => {
		const files = generate(variants['next on the server with an API']!).render();
		const services = compose(files).services;
		expect(services.shop.environment.API_URL).toBe('http://api:8080');
		expect(services.shop.networks).toEqual(['default', 'proxy']);
		expect(services.shop.labels).toContain(
			'traefik.http.routers.demo-shop-${ENVIRONMENT}-shop.rule=Host(`${SHOP_DOMAIN:?}`)',
		);
		expect(services.api.labels.join()).not.toContain('SHOP_DOMAIN');
		expect(files.get('apps/shop/next.config.ts')).toContain("output: 'standalone'");
		expect(files.get('apps/shop/Dockerfile')).toContain(
			'CMD ["node", "--import", "./load-secrets.mjs", "apps/shop/server.js"]',
		);
		expect(files.has('deploy/load-secrets.mjs')).toBe(true);
	});

	it('deploys Next.js to Vercel with its secrets as environment variables', () => {
		const files = generate(variants['next on vercel']!).render();
		const steps = JSON.stringify(workflow(files).jobs.shop.steps);
		expect(steps).toContain('node deploy/vercel-env.mjs <<< \\"$SHOP_SECRETS\\" | xargs -0');
		expect(steps).toContain('{ \\"framework\\": \\"nextjs\\" }');
		expect(files.get('apps/shop/next.config.ts')).not.toContain('standalone');
	});

	it('deploys a site with no API', () => {
		const files = generate(variants['astro site alone']!).render();
		expect(Object.keys(compose(files).services)).toEqual(['site']);
		expect(files.get('.github/workflows/deploy.yml')).toContain('"https://$DOMAIN/"');
		expect(files.has('apps/api/Dockerfile')).toBe(false);
	});
});

describe('staging and production secrets', () => {
	const files = generate(variants['full example']!).render();

	it('can push them to GitHub', () => {
		expect(files.get('justfile')).toContain('./geek secrets push {{ env }}');
	});

	it('names the GitHub secret the way geek writes it', () => {
		expect(files.get('docs/secrets.md')).toContain('`API_SECRETS`');
		expect(files.get('.github/workflows/deploy.yml')).toContain('${{ secrets.API_SECRETS }}');
	});
});

describe('spartan ui', () => {
	const spartan = generate(variants['angular with spartan ui']!).render();
	const plain = generate(variants['angular without a component library']!).render();

	it('copies the components and maps their import paths', () => {
		expect(spartan.has('apps/web/libs/ui/button/src/lib/hlm-button.ts')).toBe(true);
		const tsconfig = JSON.parse(spartan.get('apps/web/tsconfig.json')!);
		expect(tsconfig.compilerOptions.paths['@spartan-ng/helm/field']).toEqual([
			'./libs/ui/field/src/index.ts',
		]);
		expect(JSON.parse(spartan.get('apps/web/tsconfig.app.json')!).include).toContain(
			'libs/ui/**/src/**/*.ts',
		);
		expect(plain.has('apps/web/libs/ui/button/src/lib/hlm-button.ts')).toBe(false);
		expect(
			JSON.parse(plain.get('apps/web/tsconfig.json')!).compilerOptions.paths,
		).toBeUndefined();
	});

	it('uses the components in the example', () => {
		expect(spartan.get('apps/web/src/app/features/products/product-form.ts')).toContain(
			'<hlm-field>',
		);
		expect(plain.get('apps/web/src/app/features/products/product-form.ts')).not.toContain(
			'hlm',
		);
	});

	it('styles with the Spartan theme', () => {
		expect(spartan.get('apps/web/src/styles.css')).toContain('hlm-tailwind-preset.css');
		expect(spartan.get('apps/web/src/app/app.config.ts')).toContain('provideSpartanHlm()');
	});

	it('can add more components, and keeps Nx out of the way', () => {
		expect(spartan.get('justfile')).toContain('ng generate @spartan-ng/cli:ui');
		expect(spartan.get('pnpm-workspace.yaml')).toContain("'nx': false");
		expect(spartan.get('.gitignore')).toContain('.nx/');
		expect(plain.get('pnpm-workspace.yaml')).not.toContain('nx');
	});
});

describe('astro', () => {
	const sveltia = generate(variants['astro with sveltia and daisyUI']!).render();
	const pages = generate(variants['astro with pages cms, plain CSS, clean']!).render();
	const sanity = generate(variants['astro with sanity, next to an API']!).render();

	it('wires only the chosen CMS', () => {
		expect(sveltia.has('apps/web/public/admin/config.yml')).toBe(true);
		expect(sveltia.has('.pages.yml')).toBe(false);
		expect(pages.get('.pages.yml')).toContain('path: apps/web/src/content/posts');
		expect(pages.has('apps/web/public/admin/index.html')).toBe(false);
		expect(sanity.get('apps/web/astro.config.mjs')).toContain("studioBasePath: '/admin'");
		expect(sanity.has('apps/web/src/content.config.ts')).toBe(false);
	});

	it('pins the Sveltia script with an integrity hash', () => {
		expect(sveltia.get('apps/web/public/admin/index.html')).toMatch(
			/@sveltia\/cms@\d+\.\d+\.\d+.*\n.*integrity="sha384-/,
		);
	});

	it('adds sample posts only to the example', () => {
		expect(sveltia.has('apps/web/src/content/posts/hello-world.md')).toBe(true);
		expect(pages.has('apps/web/src/content/posts/hello-world.md')).toBe(false);
	});

	it("doesn't generate the API contract for a CMS site", () => {
		expect(sanity.has('libs/api-client/package.json')).toBe(false);
		expect(sanity.get('apps/web/package.json')).not.toContain('api-client');
	});

	it('formats .astro files with the Astro plugin, before the Tailwind one', () => {
		expect(JSON.parse(sveltia.get('.prettierrc')!)).toMatchObject({
			plugins: ['prettier-plugin-astro', 'prettier-plugin-tailwindcss'],
		});
	});

	it('leaves the Sanity project ID for the team to fill in', () => {
		expect(sanity.get('apps/web/.env.example')).toMatch(/^PUBLIC_SANITY_PROJECT_ID=$/m);
	});
});

describe('sortUsings', () => {
	it('puts System first, then sorts by namespace', () => {
		const input =
			'using Zebra.Api;\nusing Microsoft.EntityFrameworkCore;\nusing System.Text;\nusing Acme.Api.Common;\nusing Acme.Api;\n\nnamespace X;\n';
		expect(sortUsings(input)).toBe(
			'using System.Text;\nusing Acme.Api;\nusing Acme.Api.Common;\nusing Microsoft.EntityFrameworkCore;\nusing Zebra.Api;\n\nnamespace X;\n',
		);
	});
});

describe('agent skills', () => {
	const catalog: SkillsCatalog = {
		repoUrl: 'git@github.com:team/team-skills.git',
		commit: 'a'.repeat(40),
		categories: [
			{ id: 'common', label: 'Everyday', required: true },
			{ id: 'angular', label: 'Angular', for: ['angular'] },
			{ id: 'react', label: 'React', for: ['react'] },
			{ id: 'aspnet', label: 'ASP.NET', for: ['aspnet'] },
			{ id: 'ef', label: 'EF Core', for: ['database'] },
			{ id: 'e2e', label: 'E2E', for: ['e2e'] },
			{ id: 'web', label: 'Web platform', for: ['frontend'] },
			{ id: 'motion', label: 'Motion' },
		],
	};
	const base = answers();
	const withSkills = answers({
		skills: {
			repoUrl: catalog.repoUrl,
			commit: catalog.commit,
			categories: defaultSkillCategories(catalog, base),
		},
	});
	const files = generate(withSkills).render();
	const without = generate(base).render();

	it('ticks the categories that fit the project, and nothing else', () => {
		expect(defaultSkillCategories(catalog, base)).toEqual([
			'angular',
			'aspnet',
			'ef',
			'e2e',
			'web',
		]);
	});

	it('commits which skills to use, never the skills themselves', () => {
		const geek = JSON.parse(files.get('geek.json')!);
		expect(geek.skills).toMatchObject({
			repo: catalog.repoUrl,
			commit: catalog.commit,
			categories: ['angular', 'aspnet', 'ef', 'e2e', 'web'],
			vars: {
				angularDir: 'apps/web',
				apiDir: 'apps/api/src/DemoShop.Api',
				e2eDir: 'apps/web',
			},
		});
		for (const output of [files, without]) {
			expect([...output.keys()].filter((path) => path.includes('skills/'))).toEqual([]);
		}
	});

	it('keeps the reports skills write out of git', () => {
		expect(files.get('.gitignore')).toContain('.agents/audits/');
		expect(files.get('.gitignore')).toContain('skills-lock.json');
		expect(without.get('.gitignore')).not.toContain('.agents/');
	});

	it('tells agents to leave the installed skills alone', () => {
		expect(files.get('AGENTS.md')).toContain('Never install, save or update a skill yourself');
	});

	it('passes recipe arguments through whole', () => {
		const justfile = files.get('justfile')!;
		expect(justfile).toContain('./geek secrets members "$@"');
		expect(justfile).toMatch(/\[unix\]\n\[positional-arguments\]\n\[group\("secrets"\)\]/);
		// On Windows, as a PowerShell script's @args.
		expect(justfile).toContain('./geek secrets members @args');
		expect(justfile).not.toContain('{{ args }}');
		// npm.ps1 drops a script's @args; npm.cmd passes them on.
		expect(
			generate(variants['npm, with react and the contract']!).render().get('justfile'),
		).toContain('npm.cmd run start -w apps/web -- @args');
	});

	it('installs them with the project and offers updates', () => {
		const justfile = files.get('justfile')!;
		expect(justfile).toMatch(/^install:\n(?: {4}.*\n)*? {4}\.\/geek skills sync$/m);
		expect(justfile).toContain('skills-update:');
		expect(justfile).toContain('./geek skills add "$@"');
		expect(without.get('justfile')).not.toContain('geek skills');
	});

	it('points every agent at the same instructions, which list the checks', () => {
		expect(files.get('GEMINI.md')).toBe('@AGENTS.md\n');
		const agents = files.get('AGENTS.md')!;
		expect(agents).toContain('## Checks');
		expect(agents).toContain('`verify-changes` skill');
		expect(without.get('AGENTS.md')).toContain('## Checks');
		expect(without.get('AGENTS.md')).not.toContain('skill');
	});
});

describe('wordpress', () => {
	const shop = generate(variants['wordpress shop with react']!).render();
	const site = generate(variants['wordpress site, clean']!).render();

	it('keeps only our theme and plugin, and the plugin list', () => {
		const siteJson = JSON.parse(shop.get('apps/site/site.json')!);
		expect(siteJson.plugins[0]).toBe('woocommerce');
		expect(siteJson.plugins).toContain('furgonetka');
		expect(siteJson.manual.map((plugin: { folder: string }) => plugin.folder)).toEqual([
			'woo-przelewy24',
		]);
		expect(shop.get('apps/site/theme/style.css')).toContain('Template: twentytwentyfive');
		expect(shop.get('apps/site/plugin/demo-shop.php')).toContain(
			'Requires Plugins: woocommerce',
		);
		expect([...shop.keys()].some((path) => path.startsWith('wp-content/'))).toBe(false);
	});

	it('installs a bought parent theme from its zip, here and on the hosting', () => {
		const bought = generate(variants['wordpress shop on a bought theme']!).render();
		expect(JSON.parse(bought.get('apps/site/site.json')!).themeFrom).toBe(
			'https://themeforest.net/downloads',
		);
		expect(bought.get('apps/site/theme/style.css')).toContain('Template: flatsome');
		expect(bought.get('apps/site/setup.php')).toContain("$site['themeFrom']");
		expect(bought.get('.github/workflows/deploy.yml')).toContain(
			'The flatsome theme is not installed there',
		);
		expect(bought.get('.github/workflows/deploy.yml')).not.toContain('theme install flatsome');
		expect(bought.get('docs/wordpress.md')).toContain('is a bought theme');
		expect(JSON.parse(shop.get('apps/site/site.json')!).themeFrom).toBeUndefined();
		expect(shop.get('.github/workflows/deploy.yml')).toContain(
			'theme install twentytwentyfive',
		);
	});

	it('offers shop plugins only with a shop', () => {
		const siteJson = JSON.parse(site.get('apps/site/site.json')!);
		expect(siteJson.plugins).toEqual(['wordpress-seo']);
		expect(siteJson.manual).toEqual([]);
		expect(site.get('apps/site/plugin/demo-shop.php')).not.toContain('Requires Plugins');
	});

	it('runs nothing of the app stack', () => {
		for (const files of [shop, site]) {
			const paths = [...files.keys()];
			expect(paths.some((path) => /\.(cs|csproj|slnx)$|^libs\/|Dockerfile/.test(path))).toBe(
				false,
			);
			expect(files.get('compose.yaml')).toContain('wordpress:');
		}
	});

	it('builds React only when chosen, as a workspace package', () => {
		expect(shop.get('pnpm-workspace.yaml')).toContain('apps/site/plugin');
		expect(shop.get('apps/site/plugin/src/price-calculator/block.json')).toBeDefined();
		expect(site.has('package.json')).toBe(false);
		expect(site.get('justfile')).toContain('git config core.hooksPath .githooks');
	});

	it('deploys over SSH with deploy-only secrets', () => {
		const geek = JSON.parse(shop.get('geek.json')!);
		expect(geek.secrets.targets.site).toEqual({ type: 'deploy' });
		const workflow = shop.get('.github/workflows/deploy.yml')!;
		expect(workflow).toContain('SITE_SECRETS');
		expect(workflow).toContain('StrictHostKeyChecking yes');
		expect(workflow).not.toMatch(/uses: (?!actions\/|pnpm\/)/);
		expect(workflow).toContain('--exclude=./node_modules');
	});

	it('keeps the design in the theme, where deploys can reach it', () => {
		expect(shop.get('apps/site/site.json')).toContain('create-block-theme');
		expect(shop.get('justfile')).toContain('theme-save:');
		expect(shop.get('apps/site/plugin/demo-shop.php')).toContain('design-for-admins.php');
		expect(shop.get('.prettierignore')).toContain('apps/site/theme/**/*.html');
		expect(shop.get('.github/workflows/deploy.yml')).toContain('::warning::Edited');
	});

	it('runs the containers as whoever runs just', () => {
		const compose = parseYaml(shop.get('compose.yaml')!);
		expect(compose.services.cli.user).toBe('${WP_UID:-1000}:${WP_GID:-1000}');
		expect(compose.services.tools.user).toBe('${WP_UID:-1000}:${WP_GID:-1000}');
		expect(compose.services.wordpress.environment.APACHE_RUN_USER).toBe('#${WP_UID:-1000}');
		expect(shop.get('justfile')).toContain('export WP_UID');
	});

	it('passes WP-CLI arguments through whole', () => {
		const justfile = shop.get('justfile')!;
		expect(justfile).toContain('[positional-arguments]');
		expect(justfile).toContain('wp "$@"');
		// On Windows, as a PowerShell script: a line would get the arguments pasted together.
		expect(justfile).toContain('[extension(".ps1")]');
		expect(justfile).toContain('-ExecutionPolicy", "Bypass", "-File")]');
		expect(justfile).toContain('wp @args');
	});

	it('leaves synced skills out of Prettier', () => {
		expect(shop.get('.prettierignore')).toContain('.agents/skills/');
	});

	it('documents the site and the hosting', () => {
		expect(shop.get('docs/wordpress.md')).toContain('Przelewy24');
		expect(shop.get('docs/deploy.md')).toContain('ssh-keyscan');
		expect(shop.has('docs/testing.md')).toBe(false);
	});
});

describe('security headers', () => {
	const policy = "object-src 'none'; base-uri 'self'; frame-ancestors 'self'";

	it('are set wherever a site is served', () => {
		const server = generate(variants['full example']!).render();
		expect(server.get('apps/web/Caddyfile')).toContain(`Content-Security-Policy "${policy}"`);
		expect(server.get('apps/api/src/DemoShop.Api/Program.cs')).toContain(
			'headers.XContentTypeOptions = "nosniff";',
		);
		const next = generate(variants['next on the server with an API']!).render();
		expect(next.get('apps/shop/next.config.ts')).toContain(policy);
		const cloudflare = generate(variants['web on cloudflare']!).render();
		expect(cloudflare.get('.github/workflows/deploy.yml')).toContain(
			`Content-Security-Policy: ${policy}`,
		);
		const vercel = generate(variants['web on vercel']!).render();
		expect(vercel.get('.github/workflows/deploy.yml')).toContain(
			'"key": "Content-Security-Policy-Report-Only"',
		);
	});

	it('are sent by the WordPress plugin, without a policy that would break plugins', () => {
		const files = generate(variants['wordpress site, clean']!).render();
		const headers = files.get('apps/site/plugin/includes/security-headers.php')!;
		expect(headers).toContain(`Content-Security-Policy: ${policy}`);
		expect(headers).not.toContain('Report-Only');
		expect([...files.values()].join('')).toContain(
			"require_once __DIR__ . '/includes/security-headers.php';",
		);
	});
});
