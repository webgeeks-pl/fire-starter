import type { Context } from '../context.ts';
import { argv } from '../package-manager.ts';
import { node } from '../versions.ts';

export function contract(ctx: Context): void {
	if (!ctx.contract) {
		return;
	}
	const { project, answers } = ctx;
	const backend = ctx.backends[0]!;
	const apiDir = ctx.csharp.projectDir(backend);
	const pkg = `@${answers.name}/api-client`;
	const contractPackage = { dir: 'libs/api-client', name: pkg };

	project.copyTemplate(ctx.template('libs-api-client'), 'libs/api-client', ctx.vars);
	project.mergeJson('libs/api-client/package.json', {
		name: pkg,
		version: '0.0.0',
		private: true,
		type: 'module',
		// Types only: they're erased at build time, so the frontends never bundle anything from here.
		types: './src/index.ts',
		exports: { '.': { types: './src/index.ts' } },
		scripts: {
			generate: 'node scripts/generate.mjs',
			watch: 'node --watch-path=openapi.json --watch-preserve-output scripts/generate.mjs',
		},
		devDependencies: { 'openapi-typescript': node.openapiTypescript },
	});

	project.addRecipe({
		group: 'contract',
		name: 'contract',
		doc: 'Regenerate the TypeScript types from the C# API (builds do this too)',
		lines: [`dotnet build ${apiDir} -nologo -v quiet`, ctx.pm.run(contractPackage, 'generate')],
	});
	project.addRecipe({
		group: 'contract',
		name: 'contract-check',
		deps: 'contract',
		doc: "Fail if the contract isn't regenerated and committed",
		lines: ['git diff --exit-code -- libs/api-client'],
	});

	project.addCommand({
		label: 'Generating the API contract',
		command: 'dotnet',
		args: ['build', apiDir, '-nologo', '-v', 'quiet'],
	});
	project.addCommand({
		label: 'Generating TypeScript types',
		...argv(ctx.pm.run(contractPackage, 'generate')),
	});
}
