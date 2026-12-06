import type { Context } from '../context.ts';
import { argv } from '../package-manager.ts';
import { appDir, type FrontendApp } from '../model.ts';
import { wordpressPaths } from './wordpress.ts';

/**
 * Values for the placeholders in the team's own skills (team-skills), which geek fills in when it copies them.
 * Per framework, so a project with two frontends gets each one's skill pointing at its own app.
 */
export function skillVars(ctx: Context): Record<string, string> {
	const backend = ctx.backends[0];
	const vars: Record<string, string> = {
		project: ctx.answers.name,
		exec: ctx.pm.exec(''),
		update: ctx.pm.update,
	};
	if (backend) {
		Object.assign(vars, {
			solution: ctx.csharp.solution,
			apiDir: ctx.csharp.projectDir(backend),
			apiTestsDir: ctx.csharp.testsDir(backend),
		});
	}
	if (ctx.contract) {
		vars['contractPackage'] = `@${ctx.answers.name}/api-client`;
	}
	if (ctx.auth !== 'none') {
		vars['authRule'] =
			'\n- **Sign-in**: reads are public and writes need a signed-in user, like Products, unless asked otherwise. In tests,\n  `factory.CreateSignedInClient()` is signed in and `CreateClient()` is not; cover a 401 for one write. See `docs/auth.md`.';
	}
	const firsts = new Map<FrontendApp['framework'], FrontendApp>();
	for (const app of ctx.frontends) {
		if (!firsts.has(app.framework)) {
			firsts.set(app.framework, app);
		}
	}
	for (const [framework, app] of firsts) {
		Object.assign(vars, {
			[`${framework}Dir`]: appDir(app),
			[`${framework}Test`]: ctx.pm.run(app, 'test'),
			[`${framework}Lint`]: ctx.pm.run(app, 'lint'),
			[`${framework}Build`]: ctx.pm.run(app, 'build'),
		});
		if (app.framework === 'angular' && app.options.uiLibrary === 'spartan') {
			vars['uiRule'] =
				'- UI: Spartan UI components in `libs/ui/` (`hlmBtn`, `hlmInput`, `<hlm-field>`…), imported from\n  `@spartan-ng/helm/<name>`. Use them before writing your own; add more with `just spartan <name>`.\n';
		}
	}
	if (ctx.frontends[0]) {
		vars['e2eDir'] = appDir(ctx.frontends[0]);
	}
	if (ctx.wordpress) {
		const paths = wordpressPaths(ctx, ctx.wordpress);
		Object.assign(vars, {
			siteDir: paths.dir,
			themeDir: paths.theme,
			pluginDir: paths.plugin,
			wpSlug: paths.slug,
			wpPrefix: paths.prefix,
		});
	}
	return vars;
}

export function ai(ctx: Context): void {
	if (!ctx.answers.extras.ai) {
		return;
	}
	const { project } = ctx;
	const web = ctx.frontends[0];
	if (ctx.answers.skills) {
		project.addRecipe({
			group: 'skills',
			name: 'skills-sync',
			doc: "Copy this project's agent skills from team-skills (also part of just install)",
			lines: ['./geek skills sync'],
		});
		project.addRecipe({
			group: 'skills',
			name: 'skills-update',
			doc: "Move to team-skills' latest skills; commit geek.json afterwards",
			lines: ['./geek skills update'],
		});
		project.addRecipe({
			group: 'skills',
			name: 'skills-list',
			doc: 'Show the skill categories, marking the ones this project uses',
			lines: ['./geek skills list'],
		});
		project.addRecipe({
			group: 'skills',
			name: 'skills-add',
			doc: "Pin a third-party repository's skills in team-skills and use them here: just skills-add owner/repo",
			params: '*args',
			lines: ['./geek skills add {{ args }}'],
		});
	}
	project.addFile('AGENTS.md', agents(ctx));
	// Claude Code reads CLAUDE.md, Gemini CLI GEMINI.md, most other tools AGENTS.md; this keeps one source for all.
	project.addFile('CLAUDE.md', '@AGENTS.md\n');
	project.addFile('GEMINI.md', '@AGENTS.md\n');

	// Runs before the justfile is assembled, so this mirrors which check recipes it will create.
	const { checks } = project;
	const allow = [
		'check',
		'build',
		'doctor',
		checks.test.length > 0 && 'test',
		checks.lint.length > 0 && 'lint',
		checks.fmt.length > 0 && 'fmt',
		checks.fmt.length > 0 && 'fmt-check',
	]
		.filter(Boolean)
		.map((name) => `Bash(just ${name})`);
	if (ctx.contract) {
		allow.push('Bash(just contract)', 'Bash(just contract-check)');
	}
	if (ctx.hasDatabase && ctx.hasCsharp) {
		allow.push('Bash(just migrations)');
	}
	allow.push('Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)');

	const mcpServers: Record<string, unknown> = {};
	if (web?.framework === 'angular') {
		// In its own folder: the Angular CLI only finds the workspace from there.
		mcpServers['angular-cli'] = argv(ctx.pm.execIn(web, 'ng mcp'));
	}
	if (ctx.hasCsharp) {
		mcpServers['microsoft-learn'] = {
			type: 'http',
			url: 'https://learn.microsoft.com/api/mcp',
		};
	}
	if (Object.keys(mcpServers).length > 0) {
		project.mergeJson('.mcp.json', { mcpServers });
	}

	const hook = (event: string) => [
		{ type: 'command', command: `"$CLAUDE_PROJECT_DIR/geek" claude-hook ${event}` },
	];
	project.mergeJson('.claude/settings.json', {
		// The commit-msg hook rejects Co-authored-by lines, so Claude shouldn't add them in the first place.
		attribution: { commit: '', pr: '' },
		enabledMcpjsonServers: Object.keys(mcpServers),
		permissions: { allow },
		hooks: {
			PreToolUse: [{ matcher: 'Edit|Write|MultiEdit|Bash', hooks: hook('guard') }],
			PostToolUse: [{ matcher: 'Edit|Write|MultiEdit', hooks: hook('after-edit') }],
		},
	});
	project.addLines('.gitignore', [
		'',
		'# Personal Claude Code settings',
		'.claude/settings.local.json',
	]);
}

function agents(ctx: Context): string {
	const { answers } = ctx;
	const skills = answers.skills !== undefined;
	const skillsSection = `## Skills

Skills come from the team's shared repository, not this one: \`just install\` copies the ones \`geek.json\` lists into
\`.claude/skills/\` and \`.agents/skills/\`, which git ignores. Change a skill in team-skills, not here.

Never install, save or update a skill yourself, even when a skill's own steps offer to: they're already installed, at a
version the team reviewed. Skip that step without asking.`;
	const layout: string[] = [];
	if (ctx.wordpress) {
		const paths = wordpressPaths(ctx, ctx.wordpress);
		layout.push(
			`| \`${paths.theme}/\` | Our child theme of \`${ctx.wordpress.options.parentTheme}\`: how the site looks |`,
			`| \`${paths.plugin}/\` | Our plugin: what the site does${ctx.wordpress.options.react ? '; React blocks in `src/`, built to `build/`' : ''} |`,
			`| \`${paths.dir}/site.json\` | The plugins and parent theme the site uses; \`just wp-setup\` installs them locally |`,
			'| `compose.yaml` | The local site in Docker: WordPress, MariaDB, WP-CLI and the PHP tools |',
		);
	}
	for (const app of ctx.frontends) {
		layout.push(
			`| \`${appDir(app)}/\` | ${{ angular: 'Angular', react: 'React', next: 'Next.js', astro: 'Astro' }[app.framework]} app (port ${ctx.ports.get(app.name)}) |`,
		);
	}
	for (const app of ctx.backends) {
		layout.push(
			`| \`${appDir(app)}/\` | ASP.NET API (port ${ctx.ports.get(app.name)}): \`src/${ctx.csharp.projectName(app)}\`, tests in \`tests/\` |`,
		);
	}
	if (ctx.contract) {
		layout.push(
			'| `libs/api-client/` | The API contract: `openapi.json` and `src/schema.ts`, both generated |',
		);
	}
	layout.push('| `docs/` | All documentation, including decisions in `docs/decisions/` |');

	const generated: string[] = [];
	if (ctx.contract) {
		generated.push(
			'`libs/api-client/openapi.json` and `src/schema.ts`: change the C# DTOs and build instead.',
		);
	}
	if (ctx.hasDatabase && ctx.hasCsharp) {
		generated.push('Migration `*.Designer.cs` files and the model snapshot.');
	}

	return `# ${answers.name}

Instructions for AI coding agents. People: start at [docs/](docs/README.md).

## Layout

| Path | What |
|---|---|
${layout.join('\n')}

## Commands

\`just\` lists everything. The ones you'll need:

- \`just check\`: everything CI runs. Before a PR, not after every edit (see **Checks** below).
- \`just dev\`: starts the whole stack. Long-running: run it in the background.
- \`just doctor\`: when something won't start, run this first; it says how to fix what's wrong.

## Rules

- Comments explain **why**, never what or how: the code shows that.
- Documentation lives in \`docs/\` only. Keep it short and in plain English.
- Never print, copy or commit secret values.${skills ? ' Settings go through the `add-setting` skill.' : ''}
${nextRule(ctx)}${wordpressRules(ctx)}${ctx.auth !== 'none' ? '- Never weaken sign-in to make something work: the API must check every write. See `docs/auth.md`.\n' : ''}${generated.length > 0 ? `- Never edit generated files:\n${generated.map((line) => `  - ${line}`).join('\n')}\n` : ''}${
		skills
			? '- Commit with the `commit` skill: the hooks reject anything else.\n- Before saying a task is done, verify it with the `verify-changes` skill and report what you ran.\n'
			: '- Commit with Conventional Commits (`.githooks/config` lists the types and scopes); never add `Co-authored-by`.\n- Before saying a task is done, run the checks below for what you changed and report what you ran.\n'
	}${skills ? `\n${skillsSection}\n` : ''}
${checks(ctx)}`;
}

function wordpressRules(ctx: Context): string {
	if (!ctx.wordpress) {
		return '';
	}
	const paths = wordpressPaths(ctx, ctx.wordpress);
	return `- WordPress, its plugins and the content aren't in this repository: only the theme and plugin are ours. Never
  edit WordPress or another plugin's files; use their hooks and filters from our plugin instead.
- Features go in the plugin, looks in the theme, so a new theme doesn't lose features.
- The theme is a child of \`${ctx.wordpress.options.parentTheme}\` and holds only what differs: values in \`theme.json\`, and copies in
  \`templates/\` and \`parts/\` of only the templates we change. Never copy a template "just in case": copies miss the
  parent's fixes. Changes made in the local Site Editor go into the theme with \`just theme-save\`.
- PHP follows WordPress's coding standards (\`just lint\`): prefix globals with \`${paths.prefix}_\`, translate text with
  the \`${paths.slug}\` text domain, escape all output (\`esc_html\`, \`esc_attr\`…), and check capabilities and nonces
  before changing anything.
- \`just wp <command>\` runs WP-CLI on the local site, e.g. \`just wp plugin list\`. A new plugin goes into
  \`${paths.dir}/site.json\` too, or teammates won't get it.
`;
}

// Next.js changes faster than any model's training data, and ships its docs for the installed version.
function nextRule(ctx: Context): string {
	const next = ctx.frontends.find((app) => app.framework === 'next');
	if (!next) {
		return '';
	}
	return `- Next.js here is likely newer than what you know: APIs, conventions and file names may differ. Before writing
  Next.js code, read the guide for it in \`${appDir(next)}/node_modules/next/dist/docs/\` (\`index.md\` lists them) and heed
  deprecation notices.
`;
}

function checks(ctx: Context): string {
	const rows: string[] = [];
	const backend = ctx.backends[0];
	if (backend) {
		const dir = ctx.csharp.projectDir(backend);
		rows.push(
			`| \`${appDir(backend)}/**/*.cs\` | \`dotnet build ${dir} -nologo -v quiet\` | ${ctx.contract ? 'Also regenerates `libs/api-client/openapi.json`' : ''} |`,
		);
		if (ctx.answers.extras.tests) {
			rows.push(
				`| API behaviour | \`dotnet test --solution ${ctx.csharp.solution} --filter-class '*<Name>*'\` | ${ctx.hasCompose ? 'Needs Docker. ' : ''}Filter to the affected class first |`,
			);
		}
		if (ctx.hasDatabase) {
			rows.push(
				`| Entity or \`AppDbContext\` | ${ctx.answers.skills ? 'the `ef-migration` skill' : '`just migration-add <Name>`, then review it'} | A reviewed migration must exist |`,
			);
		}
	}
	if (ctx.contract) {
		rows.push(
			'| DTOs or endpoints | `just contract-check` | Fails if `libs/api-client` is stale |',
		);
	}
	for (const app of ctx.frontends) {
		if (app.framework === 'angular') {
			rows.push(
				`| \`${appDir(app)}/**/*.ts,html\` | \`cd ${appDir(app)} && ${ctx.pm.exec('ng lint')}\`, then \`${ctx.pm.exec('ng test --watch=false')}\` | Lint allows zero warnings |`,
			);
			rows.push(
				`| ${app.name} routes, config or types | \`${ctx.pm.run(app, 'build')}\` | Catches strict template errors |`,
			);
		} else {
			rows.push(
				`| \`${appDir(app)}/**/*.ts,tsx\` | \`${ctx.pm.run(app, 'lint')}\`, then \`${ctx.pm.run(app, 'test')}\` | Lint allows zero warnings |`,
			);
			rows.push(
				`| ${app.name} routes, config or types | \`${ctx.pm.run(app, 'build')}\` | Runs the type checker, which tests don't |`,
			);
		}
	}
	if (ctx.wordpress) {
		const paths = wordpressPaths(ctx, ctx.wordpress);
		rows.push(
			`| \`${paths.dir}/**/*.php\` | \`just lint\` | Needs Docker. \`just fmt\` fixes much of it |`,
		);
		if (ctx.wordpress.options.react) {
			rows.push(`| \`${paths.plugin}/src/\` | \`${ctx.pm.run(paths.pkg, 'build')}\` | |`);
		}
		rows.push(
			`| How a page behaves | \`just dev\`, then open ${paths.url} | Check the page itself, not only the code |`,
		);
	}
	if (ctx.hasJs) {
		rows.push('| Anything | `just fmt-check` | `just fmt` fixes it |');
	}

	return `## Checks

Run only what a change touches, cheapest first. \`just check\` runs everything, including Docker-based tests: use it
before a pull request, not after a one-file edit.

| Changed | Run | Notes |
|---|---|---|
${rows.join('\n')}
`;
}
