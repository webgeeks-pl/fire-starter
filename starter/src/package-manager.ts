import { appDir, type PackageManager } from './model.ts';
import { node } from './versions.ts';

/** A workspace package: the name in its package.json, and its folder when it isn't an app's (apps/<name>). */
export type WorkspacePackage = { name: string; dir?: string };

/** Every command the generated project runs through its JavaScript package manager. */
export type Pm = {
	name: PackageManager;
	lockfile: string;
	/** The root package.json `packageManager` field, which corepack and editors read. */
	packageManagerField: string | undefined;
	/** How one workspace package depends on another. */
	workspaceDependency: string;
	install: string;
	ciInstall: string;
	/** Runs a package.json script of a workspace package, from the repository root. */
	run: (pkg: WorkspacePackage, script: string, args?: string) => string;
	/** Runs a package.json script of the package in the current folder. */
	runHere: (script: string) => string;
	/** Runs an installed tool (prettier, eslint, ng…) from the current folder. */
	exec: (command: string) => string;
	/** Runs an installed tool inside a workspace package's folder, from the repository root. */
	execIn: (pkg: WorkspacePackage, command: string) => string;
	/** Downloads and runs a tool that isn't a dependency. */
	dlx: (command: string) => string;
	outdated: string;
	audit: string;
	/** How to update one dependency of one app, for docs and skills. */
	update: string;
	/** Root package.json script that runs after every install: Yarn 4 skips `prepare` at the root. */
	afterInstallScript: 'prepare' | 'postinstall';
	/** For the starter's own "is it installed?" check. */
	setupHint: string;
};

const pms: Record<PackageManager, Pm> = {
	pnpm: {
		name: 'pnpm',
		lockfile: 'pnpm-lock.yaml',
		packageManagerField: `pnpm@${node.pnpm}`,
		workspaceDependency: 'workspace:*',
		install: 'pnpm install',
		ciInstall: 'pnpm install --frozen-lockfile',
		run: (pkg, script, args) => join(`pnpm --filter ${pkg.name} ${script}`, args),
		runHere: (script) => `pnpm ${script}`,
		exec: (command) => `pnpm exec ${command}`,
		execIn: (pkg, command) => `pnpm --dir ${pkg.dir ?? appDir(pkg)} exec ${command}`,
		dlx: (command) => `pnpm dlx ${command}`,
		outdated: 'pnpm outdated -r',
		audit: 'pnpm audit --prod',
		update: 'pnpm --filter <app> update <package>@<version>',
		afterInstallScript: 'prepare',
		setupHint: 'corepack enable',
	},
	npm: {
		name: 'npm',
		lockfile: 'package-lock.json',
		// npm comes with Node; pinning it would make corepack fetch a second copy.
		packageManagerField: undefined,
		workspaceDependency: '*',
		install: 'npm install',
		ciInstall: 'npm ci',
		// npm passes flags to the script only after --.
		run: (pkg, script, args) =>
			join(`npm run ${script} -w ${pkg.dir ?? appDir(pkg)}`, args && `-- ${args}`),
		runHere: (script) => `npm run ${script}`,
		// --no: fail instead of downloading something that should have been installed.
		exec: (command) => `npm exec --no -- ${command}`,
		execIn: (pkg, command) => `npm exec -w ${pkg.dir ?? appDir(pkg)} --no -- ${command}`,
		dlx: (command) => `npx --yes ${command}`,
		outdated: 'npm outdated --workspaces --include-workspace-root',
		audit: 'npm audit --omit=dev',
		update: 'npm install <package>@<version> -w <app>',
		afterInstallScript: 'prepare',
		setupHint: 'it comes with Node',
	},
	yarn: {
		name: 'yarn',
		lockfile: 'yarn.lock',
		packageManagerField: `yarn@${node.yarn}`,
		workspaceDependency: 'workspace:*',
		install: 'yarn install',
		ciInstall: 'yarn install --immutable',
		run: (pkg, script, args) => join(`yarn workspace ${pkg.name} ${script}`, args),
		runHere: (script) => `yarn ${script}`,
		exec: (command) => `yarn exec ${command}`,
		execIn: (pkg, command) => `yarn workspace ${pkg.name} exec ${command}`,
		dlx: (command) => `yarn dlx ${command}`,
		// Yarn 4 has no plain listing; this shows the same and offers to update.
		outdated: 'yarn upgrade-interactive',
		audit: 'yarn npm audit --all --recursive --environment production',
		update: 'yarn up <package>@<version>',
		afterInstallScript: 'postinstall',
		setupHint: 'corepack enable',
	},
	bun: {
		name: 'bun',
		lockfile: 'bun.lock',
		packageManagerField: `bun@${node.bun}`,
		workspaceDependency: 'workspace:*',
		install: 'bun install',
		ciInstall: 'bun install --frozen-lockfile',
		run: (pkg, script, args) => join(`bun run --cwd ${pkg.dir ?? appDir(pkg)} ${script}`, args),
		runHere: (script) => `bun run ${script}`,
		exec: (command) => `bun run ${command}`,
		execIn: (pkg, command) => `bun run --cwd ${pkg.dir ?? appDir(pkg)} ${command}`,
		dlx: (command) => `bunx ${command}`,
		outdated: "bun outdated --filter='*'",
		audit: 'bun audit --prod',
		update: 'cd <app> && bun add <package>@<version>',
		afterInstallScript: 'prepare',
		setupHint: 'see https://bun.sh',
	},
};

export function packageManager(name: PackageManager): Pm {
	return pms[name];
}

/** A command string as program and arguments, for running without a shell. Commands here never quote. */
export function argv(command: string): { command: string; args: string[] } {
	const [program = '', ...args] = command.split(' ');
	return { command: program, args };
}

function join(command: string, args: string | undefined): string {
	return args ? `${command} ${args}` : command;
}
