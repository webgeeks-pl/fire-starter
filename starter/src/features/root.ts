import type { Context } from '../context.ts';
import { node } from '../versions.ts';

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
				angularApps.map((app) => app.name),
				ctx.frontends.some((app) => app.framework === 'astro'),
			),
		);
		project.addFile(
			'.prettierignore',
			[
				'pnpm-lock.yaml',
				'**/dist/',
				'**/.angular/',
				'**/.next/',
				'**/.astro/',
				'**/bin/',
				'**/obj/',
				// Written by geek secrets sync on each machine, and ignored by git.
				'**/public/config.json',
				...(ctx.contract
					? ['libs/api-client/openapi.json', 'libs/api-client/src/schema.ts']
					: []),
				'',
			].join('\n'),
		);
		project.addCheck('fmt', 'pnpm exec prettier --write .');
		project.addCheck('fmtCheck', 'pnpm exec prettier --check .');
		project.addCommand({ label: 'Installing JS packages', command: 'pnpm', args: ['install'] });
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
		packageManager: `pnpm@${node.pnpm}`,
		engines: { node: '>=24.15' },
		// Kept for habit: they hand over to just, so there's still one place that defines each command.
		scripts: {
			dev: 'just dev',
			build: 'just build',
			test: 'just test',
		},
		devDependencies,
	});

	const packages = [...ctx.frontends.map((app) => app.name), ...(ctx.contract ? ['libs/*'] : [])];
	project.addFile(
		'pnpm-workspace.yaml',
		[
			'packages:',
			...packages.map((pkg) => `  - ${pkg}`),
			'',
			// pnpm 10 blocks install scripts unless listed; these native helpers work without theirs.
			'onlyBuiltDependencies:',
			'  - esbuild',
			'',
		].join('\n'),
	);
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
		needs.push('Node 24.15+ and pnpm (`corepack enable`)');
	}
	if (ctx.hasDatabase) {
		needs.push('Docker');
	}
	needs.push('[just](https://just.systems)');

	const web = ctx.frontends[0];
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
