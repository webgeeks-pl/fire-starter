import type { Context } from '../context.ts';
import { appDir } from '../model.ts';

export function editors(ctx: Context): void {
	if (!ctx.answers.extras.vscode) {
		return;
	}
	vscode(ctx);
	rider(ctx);
}

function vscode(ctx: Context): void {
	const { project } = ctx;
	const recommendations = ['editorconfig.editorconfig', 'nefrob.vscode-just-syntax'];
	if (ctx.hasJs) {
		recommendations.push('esbenp.prettier-vscode', 'dbaeumer.vscode-eslint', 'vitest.explorer');
	}
	if (ctx.frontends.some((app) => app.framework === 'angular')) {
		recommendations.push('angular.ng-template');
	}
	if (ctx.frontends.some((app) => app.framework === 'astro')) {
		recommendations.push('astro-build.astro-vscode');
	}
	if (ctx.frontends.length > 0 || ctx.wordpress) {
		recommendations.push('firefox-devtools.vscode-firefox-debug');
	}
	if (ctx.wordpress) {
		recommendations.push(
			'bmewburn.vscode-intelephense-client',
			'ms-azuretools.vscode-containers',
		);
	}
	if (ctx.frontends.some((app) => app.options.styling === 'tailwind')) {
		recommendations.push('bradlc.vscode-tailwindcss');
	}
	if (ctx.hasCsharp) {
		recommendations.push('ms-dotnettools.csdevkit', 'humao.rest-client');
	}
	if (ctx.answers.extras.tests && ctx.hasJs) {
		recommendations.push('ms-playwright.playwright');
	}
	if (ctx.hasDatabase) {
		recommendations.push('ms-azuretools.vscode-containers');
	}
	project.mergeJson('.vscode/extensions.json', { recommendations });

	// Hidden from search only: generated files flood the results, but stay visible in the explorer.
	const searchExclude: Record<string, boolean> = {};
	if (ctx.contract) {
		searchExclude['libs/api-client/openapi.json'] = true;
		searchExclude['libs/api-client/src/schema.ts'] = true;
	}
	if (ctx.hasDatabase && ctx.hasCsharp) {
		searchExclude['**/Migrations/*.Designer.cs'] = true;
		searchExclude['**/Migrations/*ModelSnapshot.cs'] = true;
	}

	const settings: Record<string, unknown> = {
		'editor.formatOnSave': true,
		'files.eol': '\n',
		'search.exclude': searchExclude,
	};
	if (ctx.hasJs) {
		Object.assign(settings, {
			'editor.defaultFormatter': 'esbenp.prettier-vscode',
			'editor.codeActionsOnSave': { 'source.fixAll.eslint': 'explicit' },
			'eslint.workingDirectories': ctx.frontends.map((app) => ({
				directory: appDir(app),
				changeProcessCWD: true,
			})),
			'typescript.tsdk': 'node_modules/typescript/lib',
		});
	}
	if (ctx.wordpress) {
		// WordPress itself lives in Docker, not in the repository, so the editor learns its functions from stubs.
		settings['intelephense.stubs'] = [...phpStubs, 'wordpress'];
		settings['[php]'] = { 'editor.formatOnSave': false };
	}
	if (ctx.hasCsharp) {
		settings['[csharp]'] = { 'editor.defaultFormatter': 'ms-dotnettools.csharp' };
		settings['dotnet.defaultSolution'] = ctx.csharp.solution;
	}
	project.mergeJson('.vscode/settings.json', settings);

	project.mergeJson('.vscode/tasks.json', {
		version: '2.0.0',
		tasks: [
			{
				// Ctrl+Shift+B, the default build shortcut, starts everything.
				label: 'just dev',
				type: 'shell',
				command: 'just dev',
				group: { kind: 'build', isDefault: true },
				isBackground: true,
				problemMatcher: [],
			},
			{
				label: 'just check',
				type: 'shell',
				command: 'just check',
				group: 'test',
				problemMatcher: [],
			},
		],
	});

	const configurations: Record<string, unknown>[] = [];
	for (const app of browserApps(ctx)) {
		const url = `http://localhost:${ctx.ports.get(app.name)}`;
		configurations.push(
			{
				name: `${app.name}: Chrome`,
				type: 'chrome',
				request: 'launch',
				url,
				webRoot: `\${workspaceFolder}/${appDir(app)}`,
			},
			{
				name: `${app.name}: Firefox`,
				type: 'firefox',
				request: 'launch',
				url,
				webRoot: `\${workspaceFolder}/${appDir(app)}`,
			},
		);
	}
	for (const app of ctx.backends) {
		configurations.push({
			// Attaches to the API that `just dev` started, so breakpoints work without a second copy running.
			name: `${app.name}: attach`,
			type: 'coreclr',
			request: 'attach',
			processName: ctx.csharp.projectName(app),
		});
	}
	project.mergeJson('.vscode/launch.json', { version: '0.2.0', configurations });
}

// Intelephense's defaults: setting the list replaces them, so they're repeated before adding WordPress.
const phpStubs = [
	'apache',
	'bcmath',
	'Core',
	'ctype',
	'curl',
	'date',
	'dom',
	'exif',
	'fileinfo',
	'filter',
	'gd',
	'hash',
	'iconv',
	'intl',
	'json',
	'libxml',
	'mbstring',
	'mysqli',
	'openssl',
	'pcre',
	'PDO',
	'Reflection',
	'session',
	'SimpleXML',
	'sodium',
	'SPL',
	'standard',
	'tokenizer',
	'xml',
	'xmlreader',
	'xmlwriter',
	'zip',
	'zlib',
];

function browserApps(ctx: Context): { name: string }[] {
	return [...ctx.frontends, ...(ctx.wordpress ? [ctx.wordpress] : [])];
}

function rider(ctx: Context): void {
	const { project } = ctx;
	project.addFile(
		'.run/dev.run.xml',
		`<component name="ProjectRunConfigurationManager">
	<configuration default="false" name="just dev" type="ShConfigurationType">
		<option name="SCRIPT_TEXT" value="just dev" />
		<option name="INDEPENDENT_SCRIPT_PATH" value="true" />
		<option name="SCRIPT_PATH" value="" />
		<option name="SCRIPT_OPTIONS" value="" />
		<option name="INDEPENDENT_SCRIPT_WORKING_DIRECTORY" value="true" />
		<option name="SCRIPT_WORKING_DIRECTORY" value="$PROJECT_DIR$" />
		<option name="INDEPENDENT_INTERPRETER_PATH" value="true" />
		<option name="INTERPRETER_PATH" value="" />
		<option name="INTERPRETER_OPTIONS" value="" />
		<option name="EXECUTE_IN_TERMINAL" value="true" />
		<option name="EXECUTE_SCRIPT_FILE" value="false" />
		<envs />
		<method v="2" />
	</configuration>
</component>
`,
	);
	for (const app of browserApps(ctx)) {
		project.addFile(
			`.run/${app.name}-chrome.run.xml`,
			`<component name="ProjectRunConfigurationManager">
	<configuration default="false" name="${app.name}: Chrome" type="JavascriptDebugType" uri="http://localhost:${ctx.ports.get(app.name)}" useFirstLineBreakpoints="false">
		<method v="2" />
	</configuration>
</component>
`,
		);
	}
}
