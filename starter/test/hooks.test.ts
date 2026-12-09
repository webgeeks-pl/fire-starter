import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultAnswers } from '../src/flow.ts';
import { generate } from '../src/generate.ts';

const hooks = generate(
	defaultAnswers('demo-shop', { config: {}, checkName: async () => undefined }),
).render();

// Built at runtime, so this file doesn't look like it holds a Google API key itself.
const fakeKey = 'AI' + 'za' + 'Q'.repeat(35);

let repo: string;

beforeEach(() => {
	repo = mkdtempSync(join(tmpdir(), 'hooks-test-'));
	execFileSync('git', ['init', '-q'], { cwd: repo });
	// Only the check under test, so the others (prettier, eslint) don't need an installed project.
	for (const path of [
		'.githooks/config',
		'.githooks/pre-commit',
		'.githooks/pre-commit.d/50-added-lines',
	]) {
		write(path, hooks.get(path)!);
	}
});

afterEach(() => {
	rmSync(repo, { recursive: true, force: true });
});

function write(path: string, content: string): void {
	mkdirSync(dirname(join(repo, path)), { recursive: true });
	writeFileSync(join(repo, path), content);
}

function commitCheck(path: string, content: string): { ok: boolean; output: string } {
	write(path, content);
	execFileSync('git', ['add', path], { cwd: repo });
	const result = spawnSync('sh', ['.githooks/pre-commit'], { cwd: repo, encoding: 'utf8' });
	return { ok: result.status === 0, output: result.stdout + result.stderr };
}

describe('pre-commit secret scan', () => {
	it('blocks a key in source code', () => {
		const { ok, output } = commitCheck('apps/web/src/maps.ts', `const key = '${fakeKey}';\n`);
		expect(ok).toBe(false);
		expect(output).toContain('Possible secrets');
	});

	it('lets a lockfile hash through when it happens to look like a key', () => {
		for (const lockfile of ['pnpm-lock.yaml', 'apps/api/src/Api/packages.lock.json']) {
			const { ok, output } = commitCheck(
				lockfile,
				`    integrity: sha512-x/${fakeKey}+w==\n`,
			);
			expect(ok, output).toBe(true);
		}
	});

	it('still finds conflict markers in a lockfile', () => {
		const { ok, output } = commitCheck('pnpm-lock.yaml', '<<<<<<< HEAD\n');
		expect(ok).toBe(false);
		expect(output).toContain('Leftovers');
	});
});
