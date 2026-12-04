import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Personal or team settings that must not ship in the public npm package: account names, collaborators, the
 * team-secrets and team-skills URLs. They live in the user's config, or in a private preset repository shared by the team.
 */
export type UserConfig = {
	github?: {
		/** The account new repositories are created under; the logged-in account when unset. */
		owner?: string;
		collaborators?: string[];
	};
	secrets?: {
		repoUrl?: string;
	};
	skills?: {
		/** Where skills come from; team-skills when unset, none when empty. */
		repoUrl?: string;
	};
};

export function configPath(): string {
	const base =
		process.platform === 'win32'
			? (process.env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming'))
			: (process.env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'));
	return join(base, 'webgeeks', 'starter.json');
}

export function readUserConfig(path = configPath()): UserConfig {
	try {
		return JSON.parse(readFileSync(path, 'utf8')) as UserConfig;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return {};
		}
		throw new Error(`Couldn't read ${path}: ${(error as Error).message}`);
	}
}

export function saveUserConfig(config: UserConfig, path = configPath()): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(config, null, '\t')}\n`);
}

/** Preset values win over the user's own, field by field, so a team preset can fill what a person left empty. */
export function mergeConfig(user: UserConfig, preset: UserConfig): UserConfig {
	return {
		github: { ...user.github, ...preset.github },
		secrets: { ...user.secrets, ...preset.secrets },
		skills: { ...user.skills, ...preset.skills },
	};
}
