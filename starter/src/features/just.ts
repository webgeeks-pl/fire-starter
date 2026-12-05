import type { Context } from '../context.ts';
import type { Recipe } from '../project.ts';

const groupOrder = [
	'setup',
	'run',
	'wordpress',
	'db',
	'migrations',
	'secrets',
	'check',
	'contract',
	'git',
	'tools',
	'maintenance',
];

export function just(ctx: Context): void {
	const { project } = ctx;
	const fromFeatures = project.recipes.splice(0);
	addCommonRecipes(ctx);
	// The everyday recipes (dev, check) lead each group; per-app and specialised ones follow.
	project.recipes.push(...fromFeatures);

	const groups = new Map<string, Recipe[]>();
	for (const recipe of project.recipes) {
		groups.set(recipe.group, [...(groups.get(recipe.group) ?? []), recipe]);
	}
	const ordered = [...groups.keys()].sort((a, b) => rank(a) - rank(b));

	const out = [
		"# just uses sh on Windows unless told otherwise, and sh usually isn't installed there.",
		'set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]',
		...(ctx.wordpress
			? [
					'',
					"# The containers run as you, so files they write into the project are yours. Docker Desktop doesn't care.",
					`export WP_UID := env('WP_UID', if os_family() == "unix" { \`id -u\` } else { "1000" })`,
					`export WP_GID := env('WP_GID', if os_family() == "unix" { \`id -g\` } else { "1000" })`,
				]
			: []),
		'',
		'[doc("List all commands")]',
		'default:',
		'    @just --list --unsorted',
	];
	for (const group of ordered) {
		out.push('', `# ─── ${title(group)} ${'─'.repeat(Math.max(3, 52 - group.length))}`);
		for (const recipe of groups.get(group)!) {
			out.push('', ...renderRecipe(recipe));
		}
	}
	project.addFile('justfile', `${out.join('\n')}\n`);
}

function rank(group: string): number {
	const index = groupOrder.indexOf(group);
	return index === -1 ? groupOrder.length : index;
}

function title(group: string): string {
	return group.charAt(0).toUpperCase() + group.slice(1);
}

function renderRecipe(recipe: Recipe): string[] {
	// {{ args }} pastes the arguments into the line, so a quoted "O nas" arrives as two. On Windows they come whole as
	// a PowerShell script's @args, but npm's and corepack's PowerShell wrappers (npm.ps1, pnpm.ps1) drop them all:
	// their .cmd twins pass them on, -- included. Tested on a real Windows runner.
	if (!recipe.windowsLines && recipe.lines.some((line) => line.includes('{{ args }}'))) {
		return renderRecipe({
			...recipe,
			lines: recipe.lines.map((line) => line.replaceAll('{{ args }}', '"$@"')),
			windowsLines: [
				...recipe.lines.map((line) =>
					line
						.replace(/^(npm|npx|pnpm|yarn) /, '$1.cmd ')
						.replaceAll('{{ args }}', '@args'),
				),
				'exit $LASTEXITCODE',
			],
			windowsScript: true,
		});
	}
	if (recipe.windowsLines) {
		const { windowsLines, windowsScript, ...rest } = recipe;
		return [
			'[unix]',
			'[positional-arguments]',
			...renderOne(rest),
			'',
			'[windows]',
			// A script gets the arguments one by one, where a line only gets them pasted together. Windows refuses to
			// run .ps1 files unless told to, and PowerShell only runs a -File that ends in .ps1.
			...(windowsScript
				? [
						'[positional-arguments]',
						'[script("powershell.exe", "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File")]',
						'[extension(".ps1")]',
					]
				: []),
			...renderOne({ ...rest, lines: windowsLines }),
		];
	}
	return renderOne(recipe);
}

function renderOne(recipe: Recipe): string[] {
	const lines = [`[group("${recipe.group}")]`, `[doc("${recipe.doc.replaceAll('"', '\\"')}")]`];
	if (recipe.workingDirectory) {
		lines.push(`[working-directory("${recipe.workingDirectory}")]`);
	}
	if (recipe.confirm) {
		lines.push(`[confirm("${recipe.confirm}")]`);
	}
	const params = recipe.params ? ` ${recipe.params}` : '';
	const deps = recipe.deps ? ` ${recipe.deps}` : '';
	lines.push(`${recipe.name}${params}:${deps}`);
	lines.push(...recipe.lines.map((line) => `    ${line}`));
	return lines;
}

function addCommonRecipes(ctx: Context): void {
	const { project } = ctx;
	const add = (recipe: Recipe) => project.addRecipe(recipe);

	const install = [
		...(ctx.hasJs ? [ctx.pm.install] : []),
		...(ctx.wordpress
			? ['docker compose run --rm tools composer install --no-interaction --no-progress']
			: []),
		// Elsewhere the first JS install or .NET build switches them on; a WordPress site may have neither.
		...(ctx.wordpress && !ctx.hasJs && ctx.answers.extras.hooks
			? ['git config core.hooksPath .githooks']
			: []),
		...(ctx.hasDatabase && ctx.hasCsharp ? ['dotnet tool restore'] : []),
		...(ctx.hasCsharp ? [`dotnet restore ${ctx.csharp.solution}`] : []),
		// Never fails: someone without access to team-skills can still work, just without the skills.
		...(ctx.answers.skills ? ['./geek skills sync'] : []),
	];
	add({
		group: 'setup',
		name: 'setup',
		deps: ctx.wordpress ? 'install secrets-sync wp-setup' : 'install secrets-sync',
		doc: ctx.wordpress
			? 'Install everything, pull secrets and set up the local site (first run on a new machine)'
			: 'Install everything and pull secrets (first run on a new machine)',
		lines: ['@echo "Ready. Start everything with: just dev"'],
	});
	add({ group: 'setup', name: 'install', doc: 'Install packages and tools', lines: install });
	add({
		group: 'setup',
		name: 'doctor',
		doc: "Check prerequisites, secrets and services, and say how to fix what's missing",
		lines: ['./geek doctor'],
	});

	add({
		group: 'run',
		name: 'dev',
		doc: 'Start everything together; Ctrl+C stops it all',
		lines: ['./geek dev'],
	});

	add({
		group: 'secrets',
		name: 'secrets-setup',
		doc: 'First time on this machine: create your key',
		lines: ['./geek secrets setup'],
	});
	add({
		group: 'secrets',
		name: 'secrets-sync',
		doc: 'Pull the latest dev secrets into every app',
		lines: ['./geek secrets sync'],
	});
	add({
		group: 'secrets',
		name: 'secrets-edit',
		params: 'app env="dev"',
		doc: 'Edit secrets, e.g. just secrets-edit api',
		lines: ['./geek secrets edit {{ app }} --env {{ env }}'],
	});
	add({
		group: 'secrets',
		name: 'secrets-push',
		params: 'env',
		doc: 'Copy staging or production secrets to the GitHub environment, e.g. just secrets-push staging',
		lines: ['./geek secrets push {{ env }}'],
	});
	add({
		group: 'secrets',
		name: 'secrets-members',
		params: '*args="list"',
		doc: 'Manage who can decrypt: list | add <name> <key> | remove <name>',
		lines: ['./geek secrets members {{ args }}'],
	});

	const checks = project.checks;
	const checkDeps = [
		checks.fmtCheck.length > 0 && 'fmt-check',
		checks.lint.length > 0 && 'lint',
		'build',
		checks.test.length > 0 && 'test',
		ctx.contract && 'contract-check',
	].filter(Boolean);
	add({
		group: 'check',
		name: 'check',
		deps: checkDeps.join(' '),
		doc: 'Everything CI runs',
		lines: ['@echo "All checks passed."'],
	});
	add({ group: 'check', name: 'build', doc: 'Build everything', lines: checks.build });
	if (checks.test.length > 0) {
		add({
			group: 'check',
			name: 'test',
			doc: ctx.hasCompose ? 'Run the tests (API tests need Docker)' : 'Run the tests',
			lines: checks.test,
		});
	}
	if (checks.lint.length > 0) {
		add({ group: 'check', name: 'lint', doc: 'Lint the code', lines: checks.lint });
	}
	if (checks.fmt.length > 0) {
		add({ group: 'check', name: 'fmt', doc: 'Format all code', lines: checks.fmt });
		add({
			group: 'check',
			name: 'fmt-check',
			doc: 'Check formatting without changing files',
			lines: checks.fmtCheck,
		});
	}

	add({
		group: 'git',
		name: 'merge',
		params: 'branch',
		doc: 'Squash-merge a feature branch into dev and push it',
		lines: ['./geek git merge {{ branch }}'],
	});
	add({
		group: 'git',
		name: 'pr',
		doc: 'Open a pull request from this branch into dev',
		lines: ['./geek git pr'],
	});
	add({
		group: 'git',
		name: 'promote',
		params: 'target',
		doc: 'Promote dev → staging or staging → production (PR, then merge when CI passes)',
		lines: ['./geek git promote {{ target }}'],
	});

	const outdated = [
		...(ctx.hasCsharp ? [`-dotnet list ${ctx.csharp.solution} package --outdated`] : []),
		...(ctx.hasJs ? [`-${ctx.pm.outdated}`] : []),
		...(ctx.wordpress
			? [
					'-docker compose run --rm tools composer outdated --direct',
					'-docker compose run --rm cli wp plugin list --update=available',
				]
			: []),
	];
	const audit = [
		...(ctx.wordpress ? ['-docker compose run --rm tools composer audit'] : []),
		...(ctx.hasCsharp
			? [`-dotnet list ${ctx.csharp.solution} package --vulnerable --include-transitive`]
			: []),
		...(ctx.hasJs ? [`-${ctx.pm.audit}`] : []),
	];
	add({
		group: 'maintenance',
		name: 'outdated',
		doc: 'List packages with newer versions',
		lines: outdated,
	});
	add({
		group: 'maintenance',
		name: 'audit',
		doc: 'List packages with known vulnerabilities',
		lines: audit,
	});
	add({
		group: 'maintenance',
		name: 'clean',
		doc: 'Delete build output and caches',
		lines: ['./geek clean'],
	});
	add({
		group: 'maintenance',
		name: 'clean-all',
		doc: 'Also delete node_modules and bin/obj',
		confirm: 'Delete node_modules and all bin/obj folders? [y/N]',
		lines: ['./geek clean --all'],
	});
}
