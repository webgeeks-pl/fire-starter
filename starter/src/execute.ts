import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Answers } from './model.ts';
import type { Command, Project } from './project.ts';
import { seedSecrets } from './secrets.ts';

export type Reporter = {
	step(label: string): void;
	done(label: string): void;
	warn(message: string): void;
};

export type RunResult = { code: number; output: string };

/**
 * Windows can only find pnpm.cmd, dotnet.exe and friends through cmd.exe, which gets one line: each argument is
 * quoted for the program, and cmd's own special characters are escaped, or "O nas" arrives as two arguments.
 * Elsewhere the arguments go to the program as they are.
 */
export function commandLine(
	command: string,
	args: string[],
	platform: NodeJS.Platform = process.platform,
): [string, string[], { shell: boolean }] {
	if (platform !== 'win32') {
		return [command, args, { shell: false }];
	}
	const program = /\s/.test(command) ? `"${command}"` : command;
	return [[program, ...args.map(quoteForCmd)].join(' '), [], { shell: true }];
}

export function quoteForCmd(arg: string): string {
	// The rules Windows programs split their command line by: backslashes only escape before a quote.
	const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
	return quoted.replace(/[()%!^"<>&|]/g, '^$&');
}

export async function run(
	command: string,
	args: string[],
	options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<RunResult> {
	return new Promise((resolve) => {
		const [file, fileArgs, { shell }] = commandLine(command, args);
		const child = spawn(file, fileArgs, {
			cwd: options.cwd,
			// Corepack would otherwise stop to ask before downloading the pinned pnpm or Yarn.
			env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', ...options.env },
			shell,
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let output = '';
		child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
		child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
		child.on('error', (error) => resolve({ code: 127, output: error.message }));
		child.on('close', (code) => resolve({ code: code ?? 1, output }));
	});
}

export function writeProject(project: Project, target: string): void {
	for (const [path, content] of project.render()) {
		const full = join(target, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, content);
		if (project.executables.has(path)) {
			chmodSync(full, 0o755);
		}
	}
}

export class StepFailed extends Error {
	readonly label: string;
	readonly output: string;

	constructor(label: string, output: string) {
		super(`${label} failed.`);
		this.label = label;
		this.output = output;
	}
}

async function runStep(step: Command, target: string, report: Reporter): Promise<void> {
	report.step(step.label);
	const result = await run(step.command, step.args, {
		cwd: step.cwd ? join(target, step.cwd) : target,
	});
	if (result.code === 0) {
		report.done(step.label);
		return;
	}
	if (step.optional) {
		report.warn(
			`${step.label} didn't work; you can do it later. Last output:\n${tail(result.output)}`,
		);
		return;
	}
	throw new StepFailed(step.label, tail(result.output));
}

function tail(output: string, lines = 15): string {
	return output.trim().split('\n').slice(-lines).join('\n');
}

export async function execute(
	project: Project,
	answers: Answers,
	target: string,
	report: Reporter,
): Promise<void> {
	report.step('Writing files');
	writeProject(project, target);
	report.done(`Wrote ${project.render().size} files`);

	// Before installing: pnpm's prepare script switches the git hooks on, which needs a repository.
	await runStep(
		{
			label: 'Creating the git repository',
			command: 'git',
			args: ['init', '-b', answers.branches[0]!],
		},
		target,
		report,
	);

	for (const command of project.commands) {
		await runStep(command, target, report);
	}

	await runStep({ label: 'Staging files', command: 'git', args: ['add', '-A'] }, target, report);
	// --no-verify: the hooks check people's changes; this commit is the starter's own output.
	await runStep(
		{
			label: 'Making the first commit',
			command: 'git',
			args: ['commit', '-q', '--no-verify', '-m', `chore: start ${answers.name}`],
		},
		target,
		report,
	);
	for (const branch of answers.branches.slice(1)) {
		await runStep(
			{ label: `Creating the ${branch} branch`, command: 'git', args: ['branch', branch] },
			target,
			report,
		);
	}

	if (answers.github.create && answers.github.owner) {
		await createGitHubRepo(answers, target, report);
	}
	await seed(answers, target, report);
	if (answers.skills) {
		await runStep(
			{
				label: 'Copying agent skills from team-skills',
				command: join(target, process.platform === 'win32' ? 'geek.cmd' : 'geek'),
				args: ['skills', 'sync'],
				optional: true,
			},
			target,
			report,
		);
	}
}

async function createGitHubRepo(answers: Answers, target: string, report: Reporter): Promise<void> {
	const owner = answers.github.owner!;
	const slug = `${owner}/${answers.name}`;
	// The owner's token for these commands only: switching gh's active account would change it for every terminal.
	const token = await run('gh', ['auth', 'token', '--user', owner]);
	const env = token.code === 0 ? { GH_TOKEN: token.output.trim() } : {};
	const gh = async (label: string, args: string[], optional = false) => {
		report.step(label);
		const result = await run('gh', args, { cwd: target, env });
		if (result.code === 0) {
			report.done(label);
		} else if (optional) {
			report.warn(`${label} didn't work:\n${tail(result.output)}`);
		} else {
			throw new StepFailed(label, tail(result.output));
		}
	};

	await gh(`Creating ${slug} on GitHub`, [
		'repo',
		'create',
		slug,
		'--private',
		'--source',
		'.',
		'--remote',
		'origin',
	]);
	// New repositories can start with Actions off, and workflows pushed while it's off are never registered.
	await gh(
		'Turning on GitHub Actions',
		[
			'api',
			'-X',
			'PUT',
			`repos/${slug}/actions/permissions`,
			'-F',
			'enabled=true',
			'-f',
			'allowed_actions=all',
		],
		true,
	);
	report.step('Pushing branches');
	// --no-verify: the pre-push hook blocks protected branches, and creating them is the one push that must happen.
	const push = await run('git', ['push', '--no-verify', '-u', 'origin', ...answers.branches], {
		cwd: target,
		env: { ...env, GIT_TERMINAL_PROMPT: '0' },
	});
	if (push.code !== 0) {
		throw new StepFailed('Pushing branches', tail(push.output));
	}
	report.done('Pushed branches');
	await gh(
		'Making dev the default branch',
		['repo', 'edit', slug, '--default-branch', answers.branches[0]!],
		true,
	);
	await gh(
		'Turning on Dependabot alerts',
		['api', '-X', 'PUT', `repos/${slug}/vulnerability-alerts`],
		true,
	);
	for (const user of answers.github.collaborators) {
		if (user.toLowerCase() !== owner.toLowerCase()) {
			await invite(user, slug, env, target, report);
		}
	}
}

async function invite(
	user: string,
	slug: string,
	ownerEnv: NodeJS.ProcessEnv,
	target: string,
	report: Reporter,
): Promise<void> {
	const label = `Inviting ${user}`;
	report.step(label);
	const sent = await run(
		'gh',
		[
			'api',
			'-X',
			'PUT',
			`repos/${slug}/collaborators/${user}`,
			'-f',
			'permission=push',
			'--jq',
			'.id // empty',
		],
		{ cwd: target, env: ownerEnv },
	);
	if (sent.code !== 0) {
		report.warn(`${label} didn't work:\n${tail(sent.output)}`);
		return;
	}
	const invitation = sent.output.trim();
	// No invitation means GitHub added them straight away (they already had access).
	if (!invitation) {
		report.done(`Added ${user}`);
		return;
	}
	// When that account is also logged in to gh here (often a second account of the same person), accept for them
	// with its own token, so only people on other machines have an email to click.
	const token = await run('gh', ['auth', 'token', '--user', user]);
	if (token.code !== 0) {
		report.done(`Invited ${user}`);
		return;
	}
	const accepted = await run(
		'gh',
		['api', '-X', 'PATCH', `user/repository_invitations/${invitation}`],
		{
			cwd: target,
			env: { GH_TOKEN: token.output.trim() },
		},
	);
	if (accepted.code === 0) {
		report.done(`Added ${user} (accepted with their gh login on this machine)`);
	} else {
		report.done(`Invited ${user}`);
	}
}

async function seed(answers: Answers, target: string, report: Reporter): Promise<void> {
	const seeds = seedSecrets(answers);
	if (!answers.secrets.repoUrl || Object.keys(seeds).length === 0) {
		return;
	}
	// Outside the project and deleted right after, so the generated password never lands in the repository.
	const dir = mkdtempSync(join(tmpdir(), 'starter-'));
	const file = join(dir, 'seed.json');
	writeFileSync(file, JSON.stringify(seeds), { mode: 0o600 });
	try {
		await runStep(
			{
				label: 'Adding dev secrets to team-secrets',
				command: join(target, process.platform === 'win32' ? 'geek.cmd' : 'geek'),
				args: ['secrets', 'init', '--seed', file],
				optional: true,
			},
			target,
			report,
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
