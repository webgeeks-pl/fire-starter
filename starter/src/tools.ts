import { spawn } from 'node:child_process';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { commandLine, run } from './execute.ts';
import { ask } from './flow.ts';

export type Tool = 'gh' | 'git' | 'just' | 'docker' | 'dotnet';
type Manager = 'brew' | 'winget' | 'dnf' | 'apt-get' | 'pacman';

// Package names per package manager; a missing one means "send them to the website instead". Docker on Linux comes
// from Docker's own repository, which takes more setup than one command.
const packages: Record<Tool, Partial<Record<Manager, string[]>>> = {
	gh: {
		brew: ['gh'],
		winget: ['GitHub.cli'],
		dnf: ['gh'],
		'apt-get': ['gh'],
		pacman: ['github-cli'],
	},
	git: { brew: ['git'], winget: ['Git.Git'], dnf: ['git'], 'apt-get': ['git'], pacman: ['git'] },
	just: {
		brew: ['just'],
		winget: ['Casey.Just'],
		dnf: ['just'],
		'apt-get': ['just'],
		pacman: ['just'],
	},
	docker: { brew: ['--cask', 'docker-desktop'], winget: ['Docker.DockerDesktop'] },
	dotnet: {
		brew: ['--cask', 'dotnet-sdk'],
		winget: ['Microsoft.DotNet.SDK.10'],
		dnf: ['dotnet-sdk-10.0'],
		'apt-get': ['dotnet-sdk-10.0'],
		pacman: ['dotnet-sdk'],
	},
};

export const websites: Record<Tool, string> = {
	gh: 'https://cli.github.com',
	git: 'https://git-scm.com',
	just: 'https://just.systems',
	docker: 'https://docs.docker.com/get-started/get-docker/',
	dotnet: 'https://dotnet.microsoft.com/download',
};

/**
 * The commands that install a tool with this machine's own package manager, in order, or undefined when there's none
 * we know. A package manager keeps the tool updated; a copy downloaded by the starter never would be.
 */
export function installSteps(
	tool: Tool,
	platform: NodeJS.Platform,
	available: Set<string>,
	root: boolean,
): string[][] | undefined {
	const names = packages[tool];
	if (platform === 'darwin') {
		return available.has('brew') && names.brew
			? [['brew', 'install', ...names.brew]]
			: undefined;
	}
	if (platform === 'win32') {
		return available.has('winget') && names.winget
			? [
					[
						'winget',
						'install',
						'--id',
						...names.winget,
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
	if (available.has('dnf') && names.dnf) {
		return [[...sudo, 'dnf', 'install', '-y', ...names.dnf]];
	}
	if (available.has('apt-get') && names['apt-get']) {
		return [
			[...sudo, 'apt-get', 'update'],
			[...sudo, 'apt-get', 'install', '-y', ...names['apt-get']],
		];
	}
	if (available.has('pacman') && names.pacman) {
		return [[...sudo, 'pacman', '-S', '--noconfirm', ...names.pacman]];
	}
	return undefined;
}

let managers: Promise<Set<string>> | undefined;

function availableManagers(): Promise<Set<string>> {
	managers ??= (async () => {
		const found = new Set<string>();
		for (const command of ['brew', 'winget', 'sudo', 'dnf', 'apt-get', 'pacman']) {
			if ((await run(command, ['--version'])).code === 0) {
				found.add(command);
			}
		}
		return found;
	})();
	return managers;
}

export async function has(tool: Tool): Promise<boolean> {
	return (await run(tool, ['--version'])).code === 0;
}

/**
 * Offers to install a missing tool, and installs it. True once this process can run it; false when there's no
 * package manager we know, the person said no, or it didn't work.
 */
export async function offerInstall(tool: Tool, why: string): Promise<boolean> {
	const steps = installSteps(
		tool,
		process.platform,
		await availableManagers(),
		process.getuid?.() === 0,
	);
	if (!steps) {
		return false;
	}
	const shown = steps.map((step) => step.join(' ')).join(' && ');
	const password = steps.some((step) => step[0] === 'sudo') ? ' It asks for your password.' : '';
	const yes = await ask(
		p.confirm({
			message: `${tool} isn't installed; ${why}. Install it now with ${pc.cyan(shown)}?${password}`,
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
		await refreshWindowsPath();
	}
	if (!(await has(tool))) {
		p.log.warn(
			`${tool} is installed, but this terminal can't find it yet. Open a new terminal and run the starter again.`,
		);
		return false;
	}
	p.log.success(`${tool} is installed.`);
	return true;
}

/** An install only reaches the PATH of terminals opened after it, and this process started before. */
async function refreshWindowsPath(): Promise<void> {
	const result = await run('powershell.exe', [
		'-NoLogo',
		'-NoProfile',
		'-Command',
		"[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')",
	]);
	if (result.code === 0 && result.output.trim()) {
		process.env.PATH = `${result.output.trim()};${process.env.PATH ?? ''}`;
	}
}

/** For commands that talk to the person: sudo's password, the package manager's progress. */
function runInTerminal(command: string, args: string[]): Promise<number> {
	return new Promise((resolve) => {
		const [file, fileArgs, { shell }] = commandLine(command, args);
		const child = spawn(file, fileArgs, { stdio: 'inherit', shell });
		child.on('close', (code) => resolve(code ?? 1));
		child.on('error', () => resolve(127));
	});
}

/** The installed version of a tool, from the first x.y.z in its --version output. */
export async function versionOf(tool: string): Promise<[number, number, number] | undefined> {
	const result = await run(tool, ['--version']);
	const match = /(\d+)\.(\d+)\.(\d+)/.exec(result.output);
	return result.code === 0 && match
		? [Number(match[1]), Number(match[2]), Number(match[3])]
		: undefined;
}

export function atLeast(version: readonly number[], minimum: readonly number[]): boolean {
	for (let index = 0; index < minimum.length; index++) {
		const have = version[index] ?? 0;
		const need = minimum[index] ?? 0;
		if (have !== need) {
			return have > need;
		}
	}
	return true;
}

/** How to get a newer Node, for whichever way this one was installed. */
export function nodeUpgradeHint(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
	if (env.NVM_DIR || env.NVM_HOME) {
		return 'nvm install 24 && nvm use 24';
	}
	if (env.FNM_DIR || env.FNM_MULTISHELL_PATH) {
		return 'fnm install 24 && fnm use 24';
	}
	if (env.VOLTA_HOME) {
		return 'volta install node@24';
	}
	if (platform === 'darwin') {
		return 'brew upgrade node (or install it from https://nodejs.org)';
	}
	if (platform === 'win32') {
		return 'winget upgrade OpenJS.NodeJS.LTS (or install it from https://nodejs.org)';
	}
	return 'install it from https://nodejs.org or with your package manager';
}
