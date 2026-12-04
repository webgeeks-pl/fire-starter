import type { Context } from '../context.ts';
import type { Pm } from '../package-manager.ts';
import { appDir, type FrontendApp } from '../model.ts';

export function hooks(ctx: Context): void {
	if (!ctx.answers.extras.hooks) {
		return;
	}
	const { project } = ctx;

	project.copyTemplate(ctx.template('hooks'), '.githooks', ctx.vars);
	project.addFile('.githooks/config', config(ctx));
	if (ctx.hasJs) {
		project.addFile('.githooks/pre-commit.d/30-prettier', prettierCheck(ctx.pm));
		for (const app of ctx.frontends) {
			project.addFile(
				`.githooks/pre-commit.d/40-eslint-${app.name}`,
				eslintCheck(ctx.pm, appDir(app), lintedExtensions[app.framework]),
			);
		}
	}
	if (ctx.contract) {
		project.addFile('.githooks/pre-commit.d/45-contract', contractCheck(ctx));
	}
	if (ctx.wordpress) {
		project.addFile('.githooks/pre-commit.d/40-phpcs', phpcsCheck(appDir(ctx.wordpress)));
	}
	for (const path of ['.githooks/pre-commit', '.githooks/commit-msg', '.githooks/pre-push']) {
		project.markExecutable(path);
	}

	// Hooks switch themselves on during the first install, so nobody has to remember a setup step.
	const enable = 'git config core.hooksPath .githooks';
	if (ctx.hasJs) {
		project.mergeJson('package.json', {
			scripts: { [ctx.pm.afterInstallScript]: `${enable} || true` },
		});
	}
	if (ctx.hasCsharp) {
		project.addFile(
			'Directory.Build.targets',
			`<Project>
	<!-- Switches the team's git hooks on with the first build, for people who only work on the .NET side. -->
	<Target Name="EnableGitHooks" BeforeTargets="Build" Condition="'$(CI)' != 'true' And Exists('$(MSBuildThisFileDirectory).git')">
		<Exec Command="${enable}" WorkingDirectory="$(MSBuildThisFileDirectory)" ContinueOnError="true" StandardOutputImportance="low" />
	</Target>
</Project>
`,
		);
	}
}

function config(ctx: Context): string {
	const scopes = [
		...ctx.answers.apps.map((app) => app.name),
		...(ctx.contract ? ['contract'] : []),
		'docs',
		'ci',
		'deps',
	];
	return `# Settings shared by all hooks. Values are extended regular expressions; | separates alternatives.

# Nobody commits or pushes to these directly; changes arrive through merges and pull requests.
PROTECTED_BRANCHES="main|master|staging|prod|production"

COMMIT_TYPES="feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert"
# Leave empty to allow any scope.
COMMIT_SCOPES="${scopes.join('|')}"
COMMIT_MAX_LENGTH=100

# 1 rejects Co-authored-by lines (squash merges are always allowed); 0 lets them through.
BAN_CO_AUTHORS=1
`;
}

function prettierCheck(pm: Pm): string {
	return `# Formatting is checked, not fixed: rewriting files during a commit would mix unstaged edits into it.
files=$(printf '%s\\n' "$STAGED_FILES" | grep -E '\\.(ts|js|mjs|json|html|css|scss|md|yaml|yml)$')
[ -z "$files" ] && exit 0
if [ ! -d node_modules ]; then
	red "Prettier can't run yet: install packages first with  just install"
	exit 1
fi

set --
while IFS= read -r f; do set -- "$@" "$f"; done <<FILES
$files
FILES
if ! ${pm.exec('prettier')} --check --log-level warn --ignore-unknown "$@"; then
	red "Some staged files aren't formatted."
	echo "Fix with:  just fmt   then stage the result."
	exit 1
fi
`;
}

const lintedExtensions: Record<FrontendApp['framework'], string> = {
	angular: 'ts|html',
	react: 'ts|tsx',
	next: 'ts|tsx',
	astro: 'ts|astro',
};

function eslintCheck(pm: Pm, dir: string, extensions: string): string {
	return `files=$(printf '%s\\n' "$STAGED_FILES" | grep -E '^${dir}/.+\\.(${extensions})$')
[ -z "$files" ] && exit 0
if [ ! -d ${dir}/node_modules ]; then
	red "ESLint can't run yet: install packages first with  just install"
	exit 1
fi

# One argument per line, so file names with spaces stay intact.
set --
while IFS= read -r f; do set -- "$@" "\${f#${dir}/}"; done <<FILES
$files
FILES
[ $# -eq 1 ] && noun=file || noun=files
echo "› Linting $# staged $noun in ${dir}…"
if ! (cd ${dir} && ${pm.exec('eslint')} --max-warnings=0 --no-warn-ignored "$@"); then
	red "ESLint found problems in ${dir}."
	echo "Many fix themselves with:  cd ${dir} && ${pm.exec('eslint')} --fix <file>"
	exit 1
fi
`;
}

function phpcsCheck(dir: string): string {
	return `files=$(printf '%s\\n' "$STAGED_FILES" | grep -E '^${dir}/(theme|plugin)/.+\\.php$' | grep -vE '/(build|node_modules)/')
[ -z "$files" ] && exit 0
if ! docker info >/dev/null 2>&1; then
	printf '\\n\\033[33m%s\\033[0m\\n' "Skipped the PHP checks: Docker isn't running. CI checks them."
	exit 0
fi

# One argument per line, so file names with spaces stay intact.
set --
while IFS= read -r f; do set -- "$@" "$f"; done <<FILES
$files
FILES
[ $# -eq 1 ] && noun=file || noun=files
echo "› Checking $# staged PHP $noun…"
if ! docker compose run --rm -T tools vendor/bin/phpcs -q "$@"; then
	red "WordPress's coding standards found problems."
	echo "Many fix themselves with:  just fmt"
	exit 1
fi
`;
}

function contractCheck(ctx: Context): string {
	const backend = ctx.backends[0]!;
	const apiDir = ctx.csharp.projectDir(backend);
	const csharpPattern = `^${appDir(backend)}/src/.+\\.(cs|csproj)$`;
	return `# A C# change can change the API, and the frontend must see that in the same commit, or main breaks in between.
printf '%s\\n' "$STAGED_FILES" | grep -qE '${csharpPattern}' || exit 0
command -v dotnet >/dev/null 2>&1 || exit 0

echo "› Checking the API contract…"
if ! dotnet build ${apiDir} -nologo -v quiet >/dev/null 2>&1; then
	printf '\\n\\033[33m%s\\033[0m\\n' "Skipped the contract check: the API doesn't build right now (or dotnet watch holds it). CI checks it."
	exit 0
fi
${ctx.pm.run({ dir: 'libs/api-client', name: `@${ctx.answers.name}/api-client` }, 'generate')} >/dev/null 2>&1
if ! git diff --quiet -- libs/api-client || [ -n "$(git ls-files --others --exclude-standard -- libs/api-client)" ]; then
	red "Your C# changes changed the API contract, and libs/api-client was regenerated."
	echo "Review and stage it:  git add libs/api-client"
	exit 1
fi
`;
}
