import type { Context } from '../context.ts';
import { geek as geekVersion } from '../versions.ts';
import { devScript, usesConfigJson } from './frontend.ts';
import { appDir } from '../model.ts';
import { skillVars } from './ai.ts';

export function geek(ctx: Context): void {
	const { project, answers } = ctx;
	project.copyTemplate(ctx.template('geek'), '.', ctx.vars);
	project.markExecutable('geek');

	// What `geek secrets sync` writes where: one team-secrets file per app, each to the place that app reads.
	const targets: Record<string, unknown> = {};
	for (const app of ctx.backends) {
		targets[app.name] = {
			type: 'dotnet-user-secrets',
			project: `${ctx.csharp.projectDir(app)}/${ctx.csharp.projectName(app)}.csproj`,
		};
	}
	for (const app of ctx.frontends) {
		targets[app.name] = usesConfigJson(app)
			? {
					type: 'json',
					path: `${appDir(app)}/public/config.json`,
					example: `${appDir(app)}/public/config.example.json`,
				}
			: {
					type: 'dotenv',
					path: `${appDir(app)}/.env.local`,
					example: `${appDir(app)}/.env.example`,
				};
	}
	if (ctx.hasCompose) {
		targets['compose'] = { type: 'dotenv', path: '.env', example: '.env.example' };
	}

	// What `geek dev` starts, in order; each waits for the ones before it to be ready.
	const dev: Record<string, unknown>[] = [];
	if (ctx.hasCompose) {
		dev.push({ name: 'db', run: 'docker compose up -d --wait', keepRunning: true });
	}
	for (const app of ctx.backends) {
		dev.push({
			name: app.name,
			run: 'dotnet watch run --launch-profile http --non-interactive',
			cwd: ctx.csharp.projectDir(app),
			ready: `http://localhost:${ctx.ports.get(app.name)}/health`,
		});
	}
	if (ctx.contract) {
		dev.push({
			name: 'contract',
			run: ctx.pm.run(
				{ dir: 'libs/api-client', name: `@${answers.name}/api-client` },
				'watch',
			),
		});
	}
	for (const app of ctx.frontends) {
		dev.push({
			name: app.name,
			run: ctx.pm.run(app, devScript(app)),
			ready: `http://localhost:${ctx.ports.get(app.name)}`,
		});
	}

	project.mergeJson('geek.json', {
		version: geekVersion.version,
		release: geekVersion.release,
		project: answers.name,
		branches: answers.branches,
		...(ctx.hasJs ? { packageManager: ctx.pm.name } : {}),
		secrets: {
			...(answers.secrets.repoUrl ? { repo: answers.secrets.repoUrl } : {}),
			environments: ['dev'],
			targets,
		},
		dev,
		...(answers.skills
			? {
					skills: {
						repo: answers.skills.repoUrl,
						commit: answers.skills.commit,
						categories: answers.skills.categories,
						vars: skillVars(ctx),
					},
				}
			: {}),
	});
}
