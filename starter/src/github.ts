import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { readUserConfig, saveUserConfig, type UserConfig, configPath } from './config.ts';
import { run } from './execute.ts';
import { ask } from './flow.ts';

export type GhAccount = {
	login: string;
	active: boolean;
	/** Signed in, and allowed to create private repositories. */
	usable: boolean;
};

/** The accounts gh is logged in to on github.com; undefined when gh isn't installed. */
export async function ghAccounts(): Promise<GhAccount[] | undefined> {
	if ((await run('gh', ['--version'])).code !== 0) {
		return undefined;
	}
	// Logged in to nothing, gh prints a sentence instead of JSON.
	const result = await run('gh', ['auth', 'status', '--json', 'hosts']);
	try {
		return parseAccounts(result.output);
	} catch {
		return [];
	}
}

export function parseAccounts(json: string): GhAccount[] {
	type Entry = { login: string; active: boolean; state: string; scopes?: string };
	const { hosts } = JSON.parse(json) as { hosts: Record<string, Entry[]> };
	return (hosts['github.com'] ?? []).map((entry) => ({
		login: entry.login,
		active: entry.active,
		usable:
			entry.state === 'success' &&
			(entry.scopes ?? '').split(',').some((scope) => scope.trim() === 'repo'),
	}));
}

export type GitHubSetup =
	| { kind: 'ready'; owner: string }
	| { kind: 'no-gh' }
	| { kind: 'unset' }
	| { kind: 'not-logged-in'; owner: string }
	| { kind: 'cant-create'; owner: string };

/** Whether new repositories can go where the settings say, before anyone answers a question. */
export function gitHubSetup(
	owner: string | undefined,
	accounts: GhAccount[] | undefined,
): GitHubSetup {
	if (!accounts) {
		return { kind: 'no-gh' };
	}
	if (!owner) {
		return { kind: 'unset' };
	}
	const account = accounts.find(
		(candidate) => candidate.login.toLowerCase() === owner.toLowerCase(),
	);
	if (!account) {
		return { kind: 'not-logged-in', owner };
	}
	return account.usable
		? { kind: 'ready', owner: account.login }
		: { kind: 'cant-create', owner };
}

const NOWHERE = '\0nowhere';
const OTHER = '\0other';

/**
 * Settles where this run creates the GitHub repository, fixing the setup first if it can: gh logged in to that
 * account, with the right to create private repositories. Returns the owner, or undefined for no repository.
 */
export async function settleGitHubOwner(
	config: UserConfig,
	interactive: boolean,
): Promise<string | undefined> {
	let accounts = await ghAccounts();
	let owner = config.github?.owner;
	// Saved only once it works, so a typo or a failed login doesn't stick.
	const firstTime = !owner;
	let triedInstall = false;
	for (;;) {
		const setup = gitHubSetup(owner, accounts);
		if (setup.kind === 'ready') {
			if (firstTime && interactive) {
				saveUserConfig({
					...readUserConfig(),
					github: { ...readUserConfig().github, owner: setup.owner },
				});
				p.log.info(
					`Saved to ${pc.dim(configPath())}; new projects go to ${pc.cyan(setup.owner)} from now on.`,
				);
			}
			return setup.owner;
		}
		if (setup.kind === 'no-gh') {
			if (interactive && !triedInstall) {
				triedInstall = true;
				if (await installGh()) {
					accounts = await ghAccounts();
					continue;
				}
			}
			p.log.warn(
				`gh (GitHub's command line) isn't installed, so the starter can't create the GitHub repository.\nInstall it from ${pc.cyan('https://cli.github.com')} and run ${pc.cyan('gh auth login')}, or push the project yourself afterwards.`,
			);
			return undefined;
		}
		if (!interactive) {
			if (setup.kind !== 'unset') {
				p.log.warn(`${problem(setup)} The project is created without a GitHub repository.`);
			}
			return setup.kind === 'unset'
				? accounts?.find((account) => account.active && account.usable)?.login
				: undefined;
		}
		const choice =
			setup.kind === 'unset'
				? await askWhere(accounts ?? [])
				: await askFix(setup, accounts ?? []);
		if (choice === NOWHERE) {
			return undefined;
		}
		if (choice === OTHER) {
			owner = (
				await ask(
					p.text({
						message:
							'Which GitHub account? (the name in its github.com/<name> address)',
						validate: (value) =>
							/^[A-Za-z0-9-]+$/.test(value ?? '')
								? undefined
								: 'Just the account name',
					}),
				)
			).trim();
		} else {
			owner = choice;
		}
		if (gitHubSetup(owner, accounts).kind !== 'ready') {
			await logIn(owner, accounts ?? []);
			accounts = await ghAccounts();
		}
	}
}

/**
 * The commands that install gh with this machine's own package manager, in order, or undefined when it has none we
 * know. A package manager keeps gh updated; a copy downloaded by the starter would never be.
 */
export function ghInstallSteps(
	platform: NodeJS.Platform,
	available: Set<string>,
	root: boolean,
): string[][] | undefined {
	if (platform === 'darwin') {
		return available.has('brew') ? [['brew', 'install', 'gh']] : undefined;
	}
	if (platform === 'win32') {
		return available.has('winget')
			? [
					[
						'winget',
						'install',
						'--id',
						'GitHub.cli',
						'--exact',
						'--source',
						'winget',
						'--accept-package-agreements',
						'--accept-source-agreements',
					],
				]
			: undefined;
	}
	const sudo = root ? [] : available.has('sudo') ? ['sudo'] : undefined;
	if (!sudo) {
		return undefined;
	}
	if (available.has('dnf')) {
		return [[...sudo, 'dnf', 'install', '-y', 'gh']];
	}
	if (available.has('apt-get')) {
		return [
			[...sudo, 'apt-get', 'update'],
			[...sudo, 'apt-get', 'install', '-y', 'gh'],
		];
	}
	if (available.has('pacman')) {
		return [[...sudo, 'pacman', '-S', '--noconfirm', 'github-cli']];
	}
	return undefined;
}

const packageManagers = ['brew', 'winget', 'sudo', 'dnf', 'apt-get', 'pacman'];

/** Offers to install gh, and installs it. True once this process can run it. */
async function installGh(): Promise<boolean> {
	const available = new Set<string>();
	for (const command of packageManagers) {
		if ((await run(command, ['--version'])).code === 0) {
			available.add(command);
		}
	}
	const steps = ghInstallSteps(process.platform, available, process.getuid?.() === 0);
	if (!steps) {
		return false;
	}
	const shown = steps.map((step) => step.join(' ')).join(' && ');
	const sudo = steps.some((step) => step[0] === 'sudo') ? ' It asks for your password.' : '';
	const yes = await ask(
		p.confirm({
			message: `gh (GitHub's command line) isn't installed; the starter needs it to create the GitHub repository. Install it now with ${pc.cyan(shown)}?${sudo}`,
			initialValue: true,
		}),
	);
	if (!yes) {
		return false;
	}
	for (const [command, ...args] of steps) {
		if ((await runInTerminal(command!, args)) !== 0) {
			p.log.error(`${pc.cyan(`${command} ${args.join(' ')}`)} didn't work.`);
			return false;
		}
	}
	if (process.platform === 'win32') {
		findGhOnWindows();
	}
	if ((await run('gh', ['--version'])).code !== 0) {
		p.log.warn(
			"gh is installed, but this terminal can't find it yet. Open a new terminal and run the starter again.",
		);
		return false;
	}
	p.log.success('gh is installed.');
	return true;
}

/** An install only reaches the PATH of terminals opened after it, and this process started before. */
function findGhOnWindows(): void {
	const folders = [
		process.env.ProgramFiles,
		process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'),
	]
		.filter((folder): folder is string => Boolean(folder))
		.map((folder) => join(folder, 'GitHub CLI'));
	const folder = folders.find((candidate) => existsSync(join(candidate, 'gh.exe')));
	if (folder) {
		process.env.PATH = `${folder};${process.env.PATH ?? ''}`;
	}
}

/** For commands that talk to the person: sudo's password, the package manager's progress. */
function runInTerminal(command: string, args: string[]): Promise<number> {
	return new Promise((resolve) => {
		const child = spawn(command, args, {
			stdio: 'inherit',
			shell: process.platform === 'win32',
		});
		child.on('close', (code) => resolve(code ?? 1));
		child.on('error', () => resolve(127));
	});
}

function problem(setup: GitHubSetup): string {
	switch (setup.kind) {
		case 'not-logged-in':
			return `New repositories go to ${pc.cyan(setup.owner)} (your settings), but gh isn't logged in to that account.`;
		case 'cant-create':
			return `gh is logged in to ${pc.cyan(setup.owner)}, but can't create private repositories with that login.`;
		default:
			return '';
	}
}

async function askWhere(accounts: GhAccount[]): Promise<string> {
	return ask(
		p.select<string>({
			message: 'Where should your new projects live on GitHub? (asked once)',
			options: [
				...accounts.map((account) => ({
					value: account.login,
					label: account.login,
					hint: account.usable ? 'logged in with gh' : 'logged in, needs a fresh login',
				})),
				{
					value: OTHER,
					label: 'Another account',
					hint: "e.g. the team's; you'll log in to it",
				},
				{ value: NOWHERE, label: 'Nowhere for now', hint: "I'll push projects myself" },
			],
		}),
	);
}

async function askFix(
	setup: GitHubSetup & { owner: string },
	accounts: GhAccount[],
): Promise<string> {
	p.log.warn(problem(setup));
	return ask(
		p.select<string>({
			message: 'What now?',
			options: [
				{
					value: setup.owner,
					label: `Log in to ${setup.owner} now`,
					hint: 'opens your browser',
				},
				...accounts
					.filter((account) => account.usable && account.login !== setup.owner)
					.map((account) => ({
						value: account.login,
						label: `Use ${account.login} this time`,
					})),
				{ value: NOWHERE, label: "Don't create a GitHub repository this time" },
			],
		}),
	);
}

/**
 * Runs gh's own login, then makes the previously active account active again: gh makes a new login the active one
 * for every terminal, and logging in for the starter shouldn't change which account someone's other work uses.
 */
async function logIn(owner: string, accounts: GhAccount[]): Promise<void> {
	p.log.step(
		`Logging in to ${pc.cyan(owner)} with gh. In the browser, make sure you're signed in to GitHub as ${pc.cyan(owner)}, not another account.`,
	);
	await new Promise<void>((resolve) => {
		const child = spawn(
			'gh',
			[
				'auth',
				'login',
				'--hostname',
				'github.com',
				'--git-protocol',
				'https',
				'--web',
				'--scopes',
				'repo,workflow',
			],
			{ stdio: 'inherit', shell: process.platform === 'win32' },
		);
		child.on('close', () => resolve());
		child.on('error', () => resolve());
	});
	const previous = accounts.find((account) => account.active);
	if (previous && previous.login.toLowerCase() !== owner.toLowerCase()) {
		await run('gh', ['auth', 'switch', '--hostname', 'github.com', '--user', previous.login]);
	}
}
