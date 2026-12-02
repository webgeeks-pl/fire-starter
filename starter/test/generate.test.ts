import { describe, expect, it } from 'vitest';
import { defaultAnswers, type FlowEnvironment } from '../src/flow.ts';
import { generate, sortUsings } from '../src/generate.ts';
import type { Answers } from '../src/model.ts';

const env: FlowEnvironment = { config: {}, checkName: async () => undefined };

function answers(overrides: Partial<Answers> = {}): Answers {
	return { ...defaultAnswers('demo-shop', env), ...overrides };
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

describe('sortUsings', () => {
	it('puts System first, then sorts by namespace', () => {
		const input =
			'using Zebra.Api;\nusing Microsoft.EntityFrameworkCore;\nusing System.Text;\nusing Acme.Api.Common;\nusing Acme.Api;\n\nnamespace X;\n';
		expect(sortUsings(input)).toBe(
			'using System.Text;\nusing Acme.Api;\nusing Acme.Api.Common;\nusing Microsoft.EntityFrameworkCore;\nusing Zebra.Api;\n\nnamespace X;\n',
		);
	});
});
