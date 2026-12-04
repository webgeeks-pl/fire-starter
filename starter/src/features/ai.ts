import type { Context } from '../context.ts';
import { argv } from '../package-manager.ts';
import { appDir } from '../model.ts';

export function ai(ctx: Context): void {
	if (!ctx.answers.extras.ai) {
		return;
	}
	const { project } = ctx;
	const backend = ctx.backends[0];
	const web = ctx.frontends[0];
	const vars = {
		...ctx.vars,
		solution: ctx.csharp.solution,
		apiDir: backend ? ctx.csharp.projectDir(backend) : '',
		apiTestsDir: backend ? ctx.csharp.testsDir(backend) : '',
		webDir: web ? appDir(web) : '',
		contractPackage: `@${ctx.answers.name}/api-client`,
		// Commands in the skills, spelled for the chosen package manager.
		webTest: web ? ctx.pm.run(web, 'test') : '',
		webLint: web ? ctx.pm.run(web, 'lint') : '',
		webBuild: web ? ctx.pm.run(web, 'build') : '',
		exec: ctx.pm.exec(''),
		uiRule:
			web?.framework === 'angular' && web.options.uiLibrary === 'spartan'
				? '- UI: Spartan UI components in `libs/ui/` (`hlmBtn`, `hlmInput`, `<hlm-field>`…), imported from\n  `@spartan-ng/helm/<name>`. Use them before writing your own; add more with `just spartan <name>`.\n'
				: '',
		update: ctx.pm.update,
		authRule:
			ctx.auth === 'none'
				? ''
				: '\n- **Sign-in**: reads are public and writes need a signed-in user, like Products, unless asked otherwise. In tests,\n  `factory.CreateSignedInClient()` is signed in and `CreateClient()` is not; cover a 401 for one write. See `docs/auth.md`.',
	};

	project.copyTemplate(ctx.template('ai/common'), '.', vars);
	if (backend) {
		project.copyTemplate(ctx.template('ai/aspnet'), '.', vars);
		if (ctx.hasDatabase) {
			project.copyTemplate(ctx.template('ai/aspnet-db'), '.', vars);
		}
	}
	if (web) {
		project.copyTemplate(ctx.template(`ai/${web.framework}`), '.', vars);
		if (ctx.answers.extras.tests) {
			project.copyTemplate(ctx.template('ai/e2e'), '.', vars);
		}
	}
	project.addFile('.claude/skills/verify-changes/SKILL.md', verifySkill(ctx));
	project.addFile('AGENTS.md', agents(ctx));
	// Claude Code reads CLAUDE.md, most other tools read AGENTS.md; this keeps one source for both.
	project.addFile('CLAUDE.md', '@AGENTS.md\n');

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
	if (backend) {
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
	const layout: string[] = [];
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

- \`just check\`: everything CI runs. Before a PR, not after every edit (see the \`verify-changes\` skill).
- \`just dev\`: starts the whole stack. Long-running: run it in the background.
- \`just doctor\`: when something won't start, run this first; it says how to fix what's wrong.

## Rules

- Comments explain **why**, never what or how: the code shows that.
- Documentation lives in \`docs/\` only. Keep it short and in plain English.
- Never print, copy or commit secret values. Settings go through the \`add-setting\` skill.
${nextRule(ctx)}${ctx.auth !== 'none' ? '- Never weaken sign-in to make something work: the API must check every write. See `docs/auth.md`.\n' : ''}${generated.length > 0 ? `- Never edit generated files:\n${generated.map((line) => `  - ${line}`).join('\n')}\n` : ''}- Commit with the \`commit\` skill: the hooks reject anything else.
- Before saying a task is done, verify it with the \`verify-changes\` skill and report what you ran.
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

function verifySkill(ctx: Context): string {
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
				'| Entity or `AppDbContext` | the `ef-migration` skill | A reviewed migration must exist |',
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
	if (ctx.hasJs) {
		rows.push('| Anything | `just fmt-check` | `just fmt` fixes it |');
	}

	return `---
name: verify-changes
description: Pick and run the smallest set of checks that proves a change works, mirroring what CI and the git hooks enforce. Use before reporting a task done or before committing.
---

# Verify changes

Run only what the change touches, cheapest first, and stop at the first failure. \`just check\` runs everything
(including Docker-based tests): use it before a pull request, not after a one-file edit.

Start with \`git status --short\`.

| Changed | Run | Notes |
|---|---|---|
${rows.join('\n')}

## Reading failures

- Long output: \`... 2>&1 | tail -40\`. Errors are at the end.
- \`dotnet build\` prints each error twice; fix the first and rebuild.
- "Docker isn't running" from the API tests is the environment, not your change. Say so.

## Finish

Report what you ran and the result. If you skipped a check, say so instead of implying it passed.
`;
}
