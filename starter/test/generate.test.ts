import { describe, expect, it } from 'vitest';
import { defaultAnswers, type FlowEnvironment } from '../src/flow.ts';
import { generate, sortUsings } from '../src/generate.ts';
import type { Answers } from '../src/model.ts';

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
	'next.js, plain CSS, alone': answers({
		databases: [],
		apps: [reactApp('css', 'none', 'next')],
	}),
	'no extras': answers({
		extras: { tests: false, hooks: false, ci: false, vscode: false, ai: false },
	}),
};

describe.each(Object.entries(variants))('%s', (_, input) => {
	const files = generate(input).render();

	it('leaves no template placeholders behind', () => {
		for (const [path, content] of files) {
			expect(content, path).not.toMatch(/<%=|__\w+__/);
			expect(path).not.toMatch(/_dot_|__\w+__/);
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
		expect(withShadcn.has('web/src/components/ui/button.tsx')).toBe(true);
		expect(withShadcn.get('web/package.json')).toContain('radix-ui');
		expect(plain.has('web/src/components/ui/button.tsx')).toBe(false);
		expect(plain.get('web/package.json')).not.toContain('tailwindcss');
	});

	it('uses the Angular parser only for Angular templates', () => {
		expect(withShadcn.get('.prettierrc')).not.toContain('angular');
	});

	it('calls the API only when there is one', () => {
		expect(withShadcn.has('web/src/app/api-client.ts')).toBe(true);
		expect(alone.has('web/src/app/api-client.ts')).toBe(false);
		expect(alone.get('web/vite.config.ts')).not.toContain('proxy');
		expect(alone.get('web/package.json')).not.toContain('@tanstack/react-query');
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
			path: 'web/.env.local',
		});
		expect(full.has('web/public/config.example.json')).toBe(false);
		expect(full.get('.github/workflows/ci.yml')).not.toContain('config.json');
	});

	it('forwards /api to the API only when there is one', () => {
		expect(full.get('web/next.config.ts')).toContain('rewrites');
		expect(alone.get('web/next.config.ts')).not.toContain('rewrites');
	});

	it('starts the dev server, not the production one', () => {
		expect(full.get('geek.json')).toContain('pnpm --filter web dev');
		expect(full.get('web/playwright.config.ts')).toContain("command: 'pnpm dev'");
	});

	it('marks shadcn/ui for server components', () => {
		expect(JSON.parse(full.get('web/components.json')!)).toMatchObject({ rsc: true });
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
