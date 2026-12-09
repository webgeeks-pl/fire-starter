#!/usr/bin/env node
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import {
	configPath,
	mergeConfig,
	readUserConfig,
	saveUserConfig,
	type UserConfig,
} from './config.ts';
import { execute, run, StepFailed } from './execute.ts';
import {
	ask,
	askCollaborators,
	askSecretsRepo,
	Cancelled,
	defaultAnswers,
	type FlowEnvironment,
	runFlow,
	summary,
	usesJs,
} from './flow.ts';
import { generate } from './generate.ts';
import { settleGitHubOwner } from './github.ts';
import { atLeast, has, nodeUpgradeHint, offerInstall, versionOf, websites } from './tools.ts';
import {
	appDir,
	type Answers,
	databaseLabels,
	defaultExtras,
	defaultSkillCategories,
	type FrontendApp,
	frontendHostsFor,
	packageManagerLabels,
	type SkillCategory,
	type SkillsCatalog,
	wordpressOf,
} from './model.ts';
import { wordpressFeatures } from './wordpress.ts';
import { packageManager } from './package-manager.ts';
import { dotnet as dotnetVersions, teamSkills } from './versions.ts';
import { validateProjectName } from './naming.ts';

const help = `Usage: pnpm create @webgeeks-pl/starter [name] [options]

Options:
  --yes             Use the defaults for everything that isn't given
  --config <file>   Read answers from a JSON file (see docs) instead of asking
  --preset <git>    Use a team preset repository for collaborators, secrets and other settings
  --dry-run         Show what would be created, without writing anything
  -h, --help        Show this help
`;

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			yes: { type: 'boolean', short: 'y' },
			config: { type: 'string' },
			preset: { type: 'string' },
			'dry-run': { type: 'boolean' },
			help: { type: 'boolean', short: 'h' },
		},
	});
	if (values.help) {
		process.stdout.write(help);
		return;
	}
	const interactive = !values.yes && !values.config;

	p.intro(pc.bgYellow(pc.black(' webgeeks starter ')));
	await preflight(interactive);

	let config = readUserConfig();
	if (values.preset) {
		config = mergeConfig(config, await readPreset(values.preset));
	}
	const owner = await settleGitHubOwner(config, interactive);
	config = { ...config, github: { ...config.github, owner } };
	if (interactive && owner && config.github?.collaborators === undefined) {
		const collaborators = await askCollaborators();
		config = { ...config, github: { ...config.github, collaborators } };
		saveUserConfig({
			...readUserConfig(),
			github: { ...readUserConfig().github, collaborators },
		});
		p.log.info(`Saved to ${pc.dim(configPath())}; you won't be asked again.`);
	}
	// Saved even when empty, so someone without team-secrets isn't asked every time.
	if (interactive && config.secrets?.repoUrl === undefined) {
		const repoUrl = await askSecretsRepo();
		config = { ...config, secrets: { ...config.secrets, repoUrl } };
		saveUserConfig({
			...readUserConfig(),
			secrets: { ...readUserConfig().secrets, repoUrl },
		});
		p.log.info(`Saved to ${pc.dim(configPath())}; you won't be asked again.`);
	}

	const ghUser = await githubUser();
	const env: FlowEnvironment = {
		config,
		ghUser,
		skills: await readSkillsCatalog(config.skills?.repoUrl ?? teamSkills),
		initialName: positionals[0],
		checkName: (name) => checkName(name, config, ghUser),
	};

	let answers: Answers;
	if (interactive) {
		answers = await runFlow(env);
	} else {
		answers = nonInteractiveAnswers(env, positionals[0], values.config);
		const problem = validateProjectName(answers.name) ?? (await env.checkName(answers.name));
		if (problem) {
			throw new Error(problem);
		}
		p.note(summary(answers), 'Creating');
	}

	await checkTools(answers, interactive);
	const target = resolve(answers.name);
	const project = generate(answers);
	if (project.render().has('compose.yaml')) {
		await checkDocker(interactive);
	}

	if (values['dry-run']) {
		const files = [...project.render().keys()];
		p.note(files.join('\n'), `${files.length} files`);
		p.note(
			project.commands
				.map((command) => `${command.label}: ${command.command} ${command.args.join(' ')}`)
				.join('\n'),
			'Then it would run',
		);
		p.outro('Dry run: nothing was written.');
		return;
	}

	// Checked again: minutes may have passed since the name was entered.
	const problem = await env.checkName(answers.name);
	if (problem) {
		throw new Error(problem);
	}

	const spin = p.spinner();
	// Spinners redraw the line; in CI logs and pipes that turns into hundreds of repeated lines.
	const reporter = process.stdout.isTTY
		? {
				step: (label: string) => spin.start(label),
				done: (label: string) => spin.stop(label),
				warn: (message: string) => {
					spin.stop(pc.yellow('Skipped'));
					p.log.warn(message);
				},
			}
		: {
				step: () => {},
				done: (label: string) => p.log.step(label),
				warn: (message: string) => p.log.warn(message),
			};
	await execute(project, answers, target, reporter);

	const web = answers.apps.find((app) => app.kind === 'frontend');
	const site = wordpressOf(answers);
	p.note(
		[
			`cd ${answers.name}`,
			...(site
				? [
						...(site.options.parentThemeFrom
							? [
									pc.dim(
										`put ${site.options.parentTheme}'s zip (from ${site.options.parentThemeFrom}) in ${appDir(site)}/downloads/`,
									),
								]
							: []),
						'just setup',
						'just dev',
						pc.dim('then open http://localhost:8080'),
					]
				: ['just dev', ...(web ? [pc.dim('then open http://localhost:4200')] : [])]),
			'',
			pc.dim('Teammates start with docs/getting-started.md.'),
		].join('\n'),
		'Next',
	);
	p.outro(`${answers.name} is ready.`);
}

async function preflight(interactive: boolean): Promise<void> {
	const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
	if (major < 22 || (major === 22 && minor < 18)) {
		throw new Error(
			`Node ${process.versions.node} is too old; the starter needs 22.18 or newer.`,
		);
	}
	if (
		!(await has('git')) &&
		!(interactive && (await offerInstall('git', 'every project is a git repository')))
	) {
		throw new Error(
			`git is required. Install it from ${websites.git} and run the starter again.`,
		);
	}
	await checkGitIdentity(interactive);
	let just = await versionOf('just');
	if (
		!just &&
		interactive &&
		(await offerInstall('just', 'every project runs its commands through it'))
	) {
		just = await versionOf('just');
	}
	if (!just) {
		p.log.warn(
			`just wasn't found: the project runs its commands through it. Install it from ${websites.just}.`,
		);
	} else if (!atLeast(just, minimumJust)) {
		p.log.warn(
			`just ${just.join('.')} is too old: projects need ${minimumJust.join('.')} or newer. Update it (${websites.just}).`,
		);
	}
}

/** Every project starts with a commit, which git refuses to make before it knows who's making it. */
async function checkGitIdentity(interactive: boolean): Promise<void> {
	const name = (await run('git', ['config', 'user.name'])).output.trim();
	const email = (await run('git', ['config', 'user.email'])).output.trim();
	if (name && email) {
		return;
	}
	if (!interactive) {
		throw new Error(
			'git doesn\'t know who you are yet. Run  git config --global user.name "Your Name"  and  git config --global user.email you@example.com, then the starter again.',
		);
	}
	p.log.info(
		"git doesn't know who you are yet; your commits are signed with this, on every project.",
	);
	const newName =
		name ||
		(await ask(
			p.text({
				message: 'Your name, for git',
				validate: (value) => (value?.trim() ? undefined : 'Your name'),
			}),
		));
	const newEmail =
		email ||
		(await ask(
			p.text({
				message: "Your email, for git (GitHub's no-reply address keeps your own private)",
				validate: (value) => (value?.includes('@') ? undefined : 'An email address'),
			}),
		));
	await run('git', ['config', '--global', 'user.name', newName.trim()]);
	await run('git', ['config', '--global', 'user.email', newEmail.trim()]);
}

const minimumJust = [1, 44];
const minimumNode = [24, 15];

/** After the questions, the tools only some projects need: checked before anything is written. */
async function checkTools(answers: Answers, interactive: boolean): Promise<void> {
	const node = process.versions.node.split('.').map(Number);
	if (usesJs(answers.apps) && !atLeast(node, minimumNode)) {
		throw new Error(
			`This project needs Node ${minimumNode.join('.')} or newer, and this is ${process.versions.node}. Update it (${nodeUpgradeHint(process.env, process.platform)}), then run the starter again.`,
		);
	}
	await checkPackageManager(answers);
	if (answers.apps.some((app) => app.kind === 'backend')) {
		let dotnet = await versionOf('dotnet');
		if (
			!dotnet &&
			interactive &&
			(await offerInstall('dotnet', 'the API is built with the .NET SDK'))
		) {
			dotnet = await versionOf('dotnet');
		}
		const sdk = dotnetVersions.sdk.split('.').map(Number).slice(0, 1);
		if (!dotnet || !atLeast(dotnet, sdk)) {
			throw new Error(
				`The API needs the .NET ${sdk[0]} SDK${dotnet ? `, and this is ${dotnet.join('.')}` : ''}. Install it from ${websites.dotnet} and run the starter again.`,
			);
		}
	}
}

/** Docker isn't needed to create the project, only to run it, so it's a warning. */
async function checkDocker(interactive: boolean): Promise<void> {
	if (!(await has('docker'))) {
		if (!(
			interactive &&
			(await offerInstall('docker', 'the project runs its database or site in it'))
		)) {
			p.log.warn(
				`Docker wasn't found: the project runs in it. Install it from ${websites.docker} before just setup.`,
			);
			return;
		}
	}
	if ((await run('docker', ['info'])).code !== 0) {
		p.log.warn(
			`Docker is installed but not running. Start it (Docker Desktop, or ${pc.cyan('sudo systemctl start docker')} on Linux) before just setup.`,
		);
	}
}

// After the questions: only the chosen one has to be there.
async function checkPackageManager(answers: Answers): Promise<void> {
	if (!usesJs(answers.apps)) {
		return;
	}
	const pm = packageManager(answers.packageManager);
	if ((await run(pm.name, ['--version'])).code !== 0) {
		throw new Error(
			`${pm.name} wasn't found, and the JavaScript apps need it (${pm.setupHint}).`,
		);
	}
}

async function githubUser(): Promise<string | undefined> {
	const result = await run('gh', ['api', 'user', '--jq', '.login']);
	return result.code === 0 ? result.output.trim() : undefined;
}

async function checkName(
	name: string,
	config: UserConfig,
	ghUser: string | undefined,
): Promise<string | undefined> {
	const target = resolve(name);
	if (existsSync(target) && readdirSync(target).length > 0) {
		return `The folder ${name}/ already exists here and isn't empty.`;
	}
	const owner = config.github?.owner;
	if (owner) {
		const token = await run('gh', ['auth', 'token', '--user', owner]);
		const env = token.code === 0 ? { GH_TOKEN: token.output.trim() } : {};
		const repo = await run('gh', ['repo', 'view', `${owner}/${name}`, '--json', 'name'], {
			env,
		});
		if (repo.code === 0) {
			return `GitHub already has a repository ${owner}/${name}.`;
		}
	}
	if (existsSync(join(teamSecretsClone(), name))) {
		return `team-secrets already has a project called ${name}.`;
	}
	// A database keeps the password it was first started with, so a deleted project's volumes would lock the new one
	// out of its own database.
	const volumes = await run('docker', [
		'volume',
		'ls',
		'--quiet',
		'--filter',
		`label=com.docker.compose.project=${name}`,
	]);
	// The output carries stderr too; Compose names its volumes <project>_<volume>, so that prefix drops any warnings.
	const left =
		volumes.code === 0
			? volumes.output.split(/\s+/).filter((volume) => volume.startsWith(`${name}_`))
			: [];
	if (left.length > 0) {
		return `Docker still has volumes from an earlier ${name} project. Remove them with: docker volume rm ${left.join(' ')}`;
	}
	return undefined;
}

/** geek's per-user cache: the starter shares its clones, so a machine has one of each team repository. */
function geekCache(): string {
	const cache =
		process.platform === 'win32'
			? (process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'))
			: process.platform === 'darwin'
				? join(homedir(), 'Library', 'Caches')
				: (process.env['XDG_CACHE_HOME'] ?? join(homedir(), '.cache'));
	return join(cache, 'webgeeks');
}

function teamSecretsClone(): string {
	return join(geekCache(), 'team-secrets');
}

/** team-skills' latest catalog, which the new project pins. Without access, the project gets no skills question. */
async function readSkillsCatalog(url: string | undefined): Promise<SkillsCatalog | undefined> {
	if (!url) {
		return undefined;
	}
	const dir = join(geekCache(), 'team-skills');
	const update = existsSync(join(dir, '.git'))
		? await run('git', ['-C', dir, 'fetch', '-q', 'origin'])
		: await run('git', ['clone', '-q', url, dir]);
	if (update.code !== 0 && !existsSync(join(dir, '.git'))) {
		p.log.warn(
			`Couldn't clone team-skills (${url}), so there are no skills to choose:\n${update.output.trim()}`,
		);
		return undefined;
	}
	const commit = await run('git', ['-C', dir, 'rev-parse', 'origin/HEAD']);
	const catalog = await run('git', ['-C', dir, 'show', `${commit.output.trim()}:catalog.json`]);
	if (commit.code !== 0 || catalog.code !== 0) {
		p.log.warn(`team-skills has no catalog.json, so there are no skills to choose.`);
		return undefined;
	}
	const { categories } = JSON.parse(catalog.output) as { categories: SkillCategory[] };
	return { repoUrl: url, commit: commit.output.trim(), categories };
}

async function readPreset(url: string): Promise<UserConfig> {
	const dir = mkdtempSync(join(tmpdir(), 'starter-preset-'));
	try {
		const clone = await run('git', ['clone', '--depth', '1', '-q', url, dir]);
		if (clone.code !== 0) {
			throw new Error(`Couldn't clone the preset ${url}:\n${clone.output.trim()}`);
		}
		return JSON.parse(readFileSync(join(dir, 'starter.json'), 'utf8')) as UserConfig;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function nonInteractiveAnswers(
	env: FlowEnvironment,
	name: string | undefined,
	file: string | undefined,
): Answers {
	const fromFile = file ? (JSON.parse(readFileSync(file, 'utf8')) as Partial<Answers>) : {};
	const finalName = name ?? fromFile.name;
	if (!finalName) {
		throw new Error('Give the project a name: pnpm create @webgeeks-pl/starter my-app --yes');
	}
	const defaults = defaultAnswers(finalName, env);
	const databases = fromFile.databases ?? defaults.databases;
	const unknown = databases.filter((db) => !(db in databaseLabels));
	if (unknown.length > 0) {
		throw new Error(`Unknown database in ${file}: ${unknown.join(', ')}`);
	}
	if (fromFile.packageManager && !(fromFile.packageManager in packageManagerLabels)) {
		throw new Error(
			`Unknown packageManager in ${file}: ${fromFile.packageManager} (pnpm, npm, yarn or bun)`,
		);
	}
	if (databases.filter((db) => db !== 'redis').length > 1) {
		throw new Error(`Choose one SQL database in ${file}; Redis can go with any of them.`);
	}
	for (const [appName, host] of Object.entries(fromFile.hosting?.frontends ?? {})) {
		const app = (fromFile.apps ?? defaults.apps).find(
			(candidate): candidate is FrontendApp =>
				candidate.kind === 'frontend' && candidate.name === appName,
		);
		if (app && !frontendHostsFor(app).includes(host)) {
			throw new Error(
				`${appName} can't run on ${host} (${file}): choose ${frontendHostsFor(app).join(' or ')}.`,
			);
		}
	}
	const apps = fromFile.apps ?? defaults.apps;
	const site = wordpressOf({ apps });
	if (site) {
		if (apps.length > 1) {
			throw new Error(`A WordPress project has only the WordPress app (${file}).`);
		}
		const unknownFeatures = site.options.features.filter(
			(feature) => !(feature in wordpressFeatures),
		);
		if (unknownFeatures.length > 0) {
			throw new Error(`Unknown WordPress features in ${file}: ${unknownFeatures.join(', ')}`);
		}
	}
	return {
		...defaults,
		...fromFile,
		name: finalName,
		// No test setup for WordPress: see askExtras.
		extras: { ...defaults.extras, ...fromFile.extras, ...(site ? { tests: false } : {}) },
		hosting: { ...defaults.hosting, ...fromFile.hosting },
		github: { ...defaults.github, ...fromFile.github },
		secrets: { ...defaults.secrets, ...fromFile.secrets },
		skills: skillsFrom(env, { ...defaults, ...fromFile }, fromFile.skills?.categories),
	};
}

function skillsFrom(
	env: FlowEnvironment,
	answers: Answers,
	categories: string[] | undefined,
): Answers['skills'] {
	const extras = { ...defaultExtras, ...answers.extras };
	if (!extras.ai || !env.skills) {
		return undefined;
	}
	const known = new Set(env.skills.categories.map((category) => category.id));
	const unknown = (categories ?? []).filter((id) => !known.has(id));
	if (unknown.length > 0) {
		throw new Error(`team-skills has no skill categories called ${unknown.join(', ')}.`);
	}
	return {
		repoUrl: env.skills.repoUrl,
		commit: env.skills.commit,
		categories: categories ?? defaultSkillCategories(env.skills, { ...answers, extras }),
	};
}

main().catch((error: unknown) => {
	if (error instanceof Cancelled) {
		p.cancel('Cancelled. Nothing was created.');
		process.exit(1);
	}
	if (error instanceof StepFailed) {
		p.log.error(`${error.label} failed:\n${error.output}`);
		p.cancel('Stopped. What was created so far is still there, so you can look at it.');
		process.exit(1);
	}
	p.cancel((error as Error).message);
	process.exit(1);
});
