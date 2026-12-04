import { createContext } from './context.ts';
import { ai } from './features/ai.ts';
import { angular } from './features/angular.ts';
import { astro } from './features/astro.ts';
import { next } from './features/next.ts';
import { react } from './features/react.ts';
import { aspnet } from './features/aspnet.ts';
import { ci } from './features/ci.ts';
import { contract } from './features/contract.ts';
import { database } from './features/database.ts';
import { deploy } from './features/deploy.ts';
import { docs } from './features/docs.ts';
import { editors } from './features/editors.ts';
import { geek } from './features/geek.ts';
import { hooks } from './features/hooks.ts';
import { just } from './features/just.ts';
import { root } from './features/root.ts';
import { wordpress } from './features/wordpress.ts';
import { wordpressDeploy } from './features/wordpress-deploy.ts';
import type { Answers } from './model.ts';
import type { Project } from './project.ts';
import { argv } from './package-manager.ts';

// Order matters only for what later features read: just and docs list the recipes and checks
// the others registered, so they run last.
const features = [
	root,
	wordpress,
	aspnet,
	database,
	contract,
	angular,
	react,
	next,
	astro,
	hooks,
	ci,
	deploy,
	wordpressDeploy,
	editors,
	geek,
	ai,
	docs,
	just,
];

export function generate(answers: Answers): Project {
	const ctx = createContext(answers);
	for (const feature of features) {
		feature(ctx);
	}
	for (const [path, content] of ctx.project.files) {
		if (path.endsWith('.cs')) {
			ctx.project.files.set(path, sortUsings(content));
		}
	}
	if (ctx.hasJs) {
		// Last, so generated JSON and code come out exactly as the project's own Prettier settings want them.
		ctx.project.addCommand({
			label: 'Formatting',
			...argv(ctx.pm.exec('prettier --write . --log-level warn')),
		});
	}
	return ctx.project;
}

/**
 * `dotnet format` wants usings sorted, and the project's own namespace sorts differently depending on its name
 * (Acme comes before Microsoft, Zebra after), so templates can't get the order right by themselves.
 */
export function sortUsings(content: string): string {
	const lines = content.split('\n');
	let end = 0;
	while (end < lines.length && /^using [\w.]+;$/.test(lines[end]!)) {
		end++;
	}
	if (end < 2) {
		return content;
	}
	const rank = (line: string) => (/^using System(\.|;)/.test(line) ? 0 : 1);
	const key = (line: string) => line.slice('using '.length, -1).toLowerCase();
	const sorted = lines
		.slice(0, end)
		.sort((a, b) => rank(a) - rank(b) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
	return [...sorted, ...lines.slice(end)].join('\n');
}
