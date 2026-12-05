import type { Context } from '../context.ts';
import { argv } from '../package-manager.ts';
import { node } from '../versions.ts';
import { appDir } from '../model.ts';

export function root(ctx: Context): void {
	const { project } = ctx;

	project.addFile('.editorconfig', editorconfig(ctx));
	project.addFile(
		'.gitattributes',
		[
			'* text=auto eol=lf',
			'# cmd.exe misreads some LF-only scripts.',
			'*.cmd text eol=crlf',
			'*.png binary',
			'*.jpg binary',
			'*.ico binary',
			'*.woff2 binary',
			'',
		].join('\n'),
	);
	project.addLines('.gitignore', [
		'# Secrets and machine-specific settings',
		'.env',
		'.env.local',
		'',
		'# Editors and OS',
		'.idea/',
		'.vscode/*',
		'!.vscode/settings.json',
		'!.vscode/extensions.json',
		'!.vscode/launch.json',
		'!.vscode/tasks.json',
		'.DS_Store',
		'Thumbs.db',
	]);
	if (ctx.answers.skills) {
		// The SEO skills save their audits there, raw pages included. What they're about to fix lives in the PR.
		// skills-lock.json is written by npx skills: a skill worth keeping goes into team-skills instead.
		project.addLines('.gitignore', [
			'',
			'# Written by agent skills and npx skills',
			'.agents/audits/',
			'skills-lock.json',
		]);
	}

	if (ctx.hasJs) {
		project.addLines('.gitignore', [
			'',
			'# Node',
			'node_modules/',
			'dist/',
			'coverage/',
			'*.log',
		]);
		addPackageJson(ctx);
		const tailwind = ctx.frontends.some((app) => app.options.styling === 'tailwind');
		const angularApps = ctx.frontends.filter((app) => app.framework === 'angular');
		project.mergeJson(
			'.prettierrc',
			prettierConfig(
				tailwind,
				angularApps.map(appDir),
				ctx.frontends.some((app) => app.framework === 'astro'),
			),
		);
		project.addFile(
			'.prettierignore',
			[
				ctx.pm.lockfile,
				...(ctx.pm.name === 'yarn' ? ['.yarn/'] : []),
				'**/dist/',
				'**/.angular/',
				'**/.next/',
				// Next.js rewrites it on each build; prettier reads only the root ignore files, not the app's.
				'**/next-env.d.ts',
				'**/.astro/',
				'**/bin/',
				'**/obj/',
				...(ctx.wordpress
					? [
							'**/build/',
							'vendor/',
							// Written by just theme-save. Block markup must stay exactly as the editor saved it.
							`${appDir(ctx.wordpress)}/theme/**/*.html`,
							`${appDir(ctx.wordpress)}/theme/theme.json`,
						]
					: []),
				// Copied from team-skills by geek and formatted there; Prettier doesn't read the .gitignore geek leaves.
				...(ctx.answers.skills ? ['.claude/skills/', '.agents/skills/'] : []),
				// Written by geek secrets sync on each machine, and ignored by git.
				'**/public/config.json',
				...(ctx.contract
					? ['libs/api-client/openapi.json', 'libs/api-client/src/schema.ts']
					: []),
				'',
			].join('\n'),
		);
		project.addCheck('fmt', ctx.pm.exec('prettier --write .'));
		project.addCheck('fmtCheck', ctx.pm.exec('prettier --check .'));
		project.addCommand({ label: 'Installing JS packages', ...argv(ctx.pm.install) });
	}

	project.addFile('README.md', readme(ctx));
}

function addPackageJson(ctx: Context): void {
	const { project, answers } = ctx;
	const tailwind = ctx.frontends.some((app) => app.options.styling === 'tailwind');
	const devDependencies: Record<string, string> = { prettier: node.prettier };
	if (ctx.frontends.some((app) => app.framework === 'astro')) {
		devDependencies['prettier-plugin-astro'] = node.prettierAstro;
	}
	if (tailwind) {
		devDependencies['prettier-plugin-tailwindcss'] = node.prettierTailwind;
	}

	project.mergeJson('package.json', {
		name: answers.name,
		private: true,
		...(ctx.pm.packageManagerField ? { packageManager: ctx.pm.packageManagerField } : {}),
		engines: { node: '>=24.15' },
		// Kept for habit: they hand over to just, so there's still one place that defines each command.
		scripts: {
			dev: 'just dev',
			build: 'just build',
			test: 'just test',
		},
		devDependencies,
	});

	const packages = [
		...ctx.frontends.map(appDir),
		...(ctx.wordpress?.options.react ? [`${appDir(ctx.wordpress)}/plugin`] : []),
		...(ctx.contract ? ['libs/*'] : []),
	];
	if (ctx.pm.name !== 'pnpm') {
		project.mergeJson('package.json', { workspaces: packages });
	}
	if (ctx.pm.name === 'npm') {
		// Some plugins lag behind ESLint majors in their declared peers (eslint-plugin-jsx-a11y and ESLint 10).
		// pnpm, Yarn and Bun warn about that; npm refuses to install.
		project.addFile('.npmrc', 'legacy-peer-deps=true\n');
	}
	if (ctx.pm.name === 'yarn') {
		// Yarn's default Plug'n'Play breaks tools that look for node_modules (Angular, Next.js, editors).
		project.addFile('.yarnrc.yml', 'nodeLinker: node-modules\n');
		project.addLines('.gitignore', ['', '# Yarn', '.yarn/', '.pnp.*']);
	}
	if (ctx.pm.name !== 'pnpm') {
		return;
	}
	project.addFile(
		'pnpm-workspace.yaml',
		[
			'packages:',
			...packages.map((pkg) => `  - ${pkg}`),
			'',
			// pnpm runs no install scripts unless listed here, and stops at any it doesn't know about.
			// false: these ship prebuilt binaries, and their scripts only build from source as a fallback.
			'allowBuilds:',
			...Object.entries(allowBuilds(ctx)).map(([name, allow]) => `  '${name}': ${allow}`),
			'',
		].join('\n'),
	);
}

function allowBuilds(ctx: Context): Record<string, boolean> {
	const builds: Record<string, boolean> = { esbuild: true };
	const frameworks = new Set(ctx.frontends.map((app) => app.framework));
	if (frameworks.has('angular')) {
		Object.assign(builds, { '@parcel/watcher': false, lmdb: false, 'msgpackr-extract': false });
	}
	if (
		ctx.frontends.some(
			(app) => app.framework === 'angular' && app.options.uiLibrary === 'spartan',
		)
	) {
		// Spartan's CLI runs on Nx, which works without its native helper.
		builds['nx'] = false;
	}
	if (frameworks.has('next') || frameworks.has('astro')) {
		builds['sharp'] = false;
	}
	if (ctx.wordpress?.options.react) {
		// @wordpress/scripts: core-js's scripts only print a funding message.
		Object.assign(builds, {
			'@parcel/watcher': false,
			'core-js': false,
			'core-js-pure': false,
		});
	}
	return builds;
}

// Angular templates need Prettier's Angular parser; other HTML (like Vite's index.html) is plain HTML.
function prettierConfig(
	tailwind: boolean,
	angularDirs: string[],
	astro: boolean,
): Record<string, unknown> {
	const plugins = [
		...(astro ? ['prettier-plugin-astro'] : []),
		...(tailwind ? ['prettier-plugin-tailwindcss'] : []),
	];
	return {
		printWidth: 100,
		tabWidth: 4,
		useTabs: true,
		singleQuote: true,
		trailingComma: 'all',
		endOfLine: 'lf',
		// The Tailwind plugin must come last: it wraps whichever parser formats the file.
		...(plugins.length > 0 ? { plugins } : {}),
		overrides: [
			...angularDirs.map((dir) => ({
				files: `${dir}/**/*.html`,
				options: { parser: 'angular' },
			})),
			{ files: '*.md', options: { proseWrap: 'preserve' } },
			{ files: ['*.yml', '*.yaml'], options: { useTabs: false, tabWidth: 2 } },
		],
	};
}

function editorconfig(ctx: Context): string {
	const sections = [
		`root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true
indent_style = tab
indent_size = 4
tab_width = 4

# YAML forbids tabs for indentation.
[*.{yml,yaml}]
indent_style = space
indent_size = 2

# Two trailing spaces are a line break in Markdown.
[*.md]
trim_trailing_whitespace = false
`,
	];
	if (ctx.hasCsharp) {
		sections.push(`[*.cs]
# Braces on the same line (K&R): the team's choice, not the C# default.
csharp_new_line_before_open_brace = none
csharp_new_line_before_else = false
csharp_new_line_before_catch = false
csharp_new_line_before_finally = false

csharp_style_namespace_declarations = file_scoped:warning
csharp_style_var_for_built_in_types = true:suggestion
csharp_style_var_when_type_is_apparent = true:suggestion
csharp_style_var_elsewhere = true:suggestion
csharp_prefer_braces = true:suggestion
dotnet_sort_system_directives_first = true

dotnet_naming_rule.private_fields_underscore.symbols = private_fields
dotnet_naming_rule.private_fields_underscore.style = underscore_camel
dotnet_naming_rule.private_fields_underscore.severity = suggestion
dotnet_naming_symbols.private_fields.applicable_kinds = field
dotnet_naming_symbols.private_fields.applicable_accessibilities = private
dotnet_naming_style.underscore_camel.required_prefix = _
dotnet_naming_style.underscore_camel.capitalization = camel_case

# Generated by EF Core; formatting them only creates noise in diffs.
[**/Migrations/*.cs]
generated_code = true
`);
	}
	return sections.join('\n');
}

function readme(ctx: Context): string {
	const needs = ['Git'];
	if (ctx.hasCsharp) {
		needs.push('.NET 10 SDK');
	}
	if (ctx.hasJs) {
		needs.push(
			ctx.pm.name === 'npm'
				? 'Node 24.15+'
				: `Node 24.15+ and ${ctx.pm.name} (${ctx.pm.setupHint})`,
		);
	}
	if (ctx.hasDatabase || ctx.wordpress) {
		needs.push('Docker');
	}
	needs.push('[just](https://just.systems)');

	const web = ctx.frontends[0] ?? ctx.wordpress;
	const devLine = web
		? `just dev                  # then open http://localhost:${ctx.ports.get(web.name)}`
		: 'just dev';

	return `# ${ctx.answers.name}

## You need

${needs.join(' · ')}

## Start

\`\`\`sh
./geek secrets setup      # first time on this machine
just setup
${devLine}
\`\`\`

Everything else is in [docs/](docs/README.md).
`;
}
