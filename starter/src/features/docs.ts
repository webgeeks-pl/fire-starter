import type { Context } from '../context.ts';
import { deployDoc, serverDockerfiles } from './deploy.ts';
import { wordpressDeployDoc } from './wordpress-deploy.ts';
import { wordpressDoc } from './wordpress-docs.ts';
import { hasExample } from './frontend.ts';
import {
	appDir,
	type AstroApp,
	databaseLabels,
	deploys,
	type NextApp,
	type ReactApp,
} from '../model.ts';

type Doc = { file: string; title: string; summary: string; body: string };

export function docs(ctx: Context): void {
	const pages = [
		gettingStarted(ctx),
		dailyWork(ctx),
		secrets(ctx),
		ctx.hasCsharp && api(ctx),
		ctx.frontends.length > 0 && web(ctx),
		ctx.contract && contract(ctx),
		(ctx.hasDatabase || ctx.hasRedis) && database(ctx),
		ctx.auth !== 'none' && auth(ctx),
		ctx.wordpress && wordpressDoc(ctx, ctx.wordpress),
		ctx.answers.extras.tests && testing(ctx),
		gitWorkflow(ctx),
		deploys(ctx.answers) &&
			(ctx.wordpress ? wordpressDeployDoc(ctx, ctx.wordpress) : deployDoc(ctx)),
		ctx.answers.extras.ci && ci(ctx),
	].filter((page): page is Doc => Boolean(page));

	for (const page of pages) {
		ctx.project.addFile(`docs/${page.file}`, `# ${page.title}\n\n${page.body.trim()}\n`);
	}

	const decisions = adrs(ctx);
	decisions.forEach((decision, index) => {
		const number = String(index + 1).padStart(4, '0');
		ctx.project.addFile(
			`docs/decisions/${number}-${decision.slug}.md`,
			decision.text.trim() + '\n',
		);
	});

	ctx.project.addFile(
		'docs/README.md',
		`# ${ctx.answers.name} docs

New here? Read [Getting started](getting-started.md), then [Daily work](daily-work.md). The rest is for when you need it.

${pages.map((page) => `- [${page.title}](${page.file}): ${page.summary}`).join('\n')}
- [Decisions](decisions/): why things are the way they are. Add one when you make a choice that someone will later ask about.
`,
	);
}

function gettingStarted(ctx: Context): Doc {
	const tools = [
		'- [Git](https://git-scm.com)',
		'- [just](https://just.systems), version 1.44 or newer',
	];
	if (ctx.hasCsharp) {
		tools.push('- [.NET 10 SDK](https://dotnet.microsoft.com/download)');
	}
	if (ctx.hasJs) {
		tools.push(nodePrerequisite(ctx));
	}
	// SQLite is a file and the API tests without a database start nothing, so only these need Docker.
	if (ctx.hasCompose) {
		tools.push(
			'- [Docker](https://docs.docker.com/get-docker/) (or Podman with the Docker CLI)',
		);
	}
	const web = ctx.frontends[0];
	const open = ctx.wordpress
		? `\n\nOpen http://localhost:${ctx.ports.get(ctx.wordpress.name)}. wp-admin is at /wp-admin: user \`admin\`, and the password
is \`WP_ADMIN_PASSWORD\` in \`.env\`. [How the site is put together](wordpress.md).`
		: web
			? `\n\nOpen http://localhost:${ctx.ports.get(web.name)}. Change some code and watch it reload.`
			: '';

	return {
		file: 'getting-started.md',
		title: 'Getting started',
		summary: 'from a fresh clone to a running app',
		body: `
About fifteen minutes, most of it downloads.

## 1. Install the tools

${tools.join('\n')}

\`./geek secrets setup\` (next step) offers to install \`just\` and the GitHub CLI if they're missing.

## 2. Get access to secrets

\`\`\`sh
./geek secrets setup
\`\`\`

This creates your personal key and prints a line for a teammate to run. Send it to them. Once they've added you,
you can read every secret the project needs. [How secrets work](secrets.md).

## 3. Install and run
${
	ctx.wordpress?.options.parentThemeFrom
		? `
The site is built on a bought theme, which isn't in git: download \`${ctx.wordpress.options.parentTheme}\`'s zip from
${ctx.wordpress.options.parentThemeFrom} into \`${appDir(ctx.wordpress)}/downloads/\` first.
`
		: ''
}
\`\`\`sh
just setup    # packages, tools and secrets${ctx.wordpress ? ', then WordPress and its plugins in Docker' : ''}
just dev      # everything at once; Ctrl+C stops it
\`\`\`${open}

## When something doesn't work

\`\`\`sh
just doctor
\`\`\`

It checks every prerequisite and tells you how to fix what's missing.
`,
	};
}

function nodePrerequisite(ctx: Context): string {
	const node = '- [Node 24.15 or newer](https://nodejs.org)';
	if (ctx.pm.name === 'npm') {
		return `${node}, which comes with npm`;
	}
	if (ctx.pm.name === 'bun') {
		return `${node}, and [Bun](https://bun.sh) to install packages (Node still runs the apps)`;
	}
	return `${node}, then \`corepack enable\` once, which provides the ${ctx.pm.name} version in package.json`;
}

function dailyWork(ctx: Context): Doc {
	const rows = [
		'| `just dev` | Start everything. Ctrl+C stops it all' +
			(ctx.hasCompose ? ', Docker services included; their data stays' : '') +
			' |',
		...(ctx.wordpress
			? [
					'| `just wp …` | Any WP-CLI command on the local site, like `just wp plugin list` |',
					`| \`just wp-setup\` | Install what \`${appDir(ctx.wordpress)}/site.json\` lists and is missing |`,
					'| `just wp-reset` | Delete the local site and set it up again |',
				]
			: ctx.answers.apps.map((app) => `| \`just ${app.name}\` | Start only ${app.name} |`)),
		'| `just check` | Everything CI checks, before you open a pull request |',
		'| `just fmt` | Format all code |',
		'| `just secrets-sync` | Pull secrets after a teammate changed them |',
	];
	if (ctx.sql === 'postgres' || ctx.sql === 'sqlserver') {
		rows.push('| `just db-shell` | Open a SQL prompt in the local database |');
	}
	if (ctx.hasDatabase && ctx.hasCsharp) {
		rows.push('| `just migration-add Name` | Add a database migration |');
	}
	if (ctx.frontends.some((app) => app.framework === 'angular')) {
		rows.push('| `just ng generate …` | Any Angular CLI command |');
	}
	if (
		ctx.frontends.some((app) => app.framework === 'react' && app.options.uiLibrary === 'shadcn')
	) {
		rows.push('| `just shadcn add dialog` | Add shadcn/ui components |');
	}
	if (
		ctx.frontends.some(
			(app) => app.framework === 'angular' && app.options.uiLibrary === 'spartan',
		)
	) {
		rows.push('| `just spartan dialog` | Add Spartan UI components |');
	}

	return {
		file: 'daily-work.md',
		title: 'Daily work',
		summary: 'the commands you use every day',
		body: `
Every command starts with \`just\`, and \`just\` alone lists them all, grouped. The common ones:

| Command | What it does |
|---|---|
${rows.join('\n')}

${ctx.hasJs ? `The \`package.json\` scripts (\`${ctx.pm.runHere('dev')}\`, \`${ctx.pm.runHere('build')}\`, \`${ctx.pm.runHere('test')}\`) do the same thing, for habit's sake.\n` : ''}
## Editors

- **VS Code**: open the folder and accept the recommended extensions. Ctrl+Shift+B runs \`just dev\`; the Run panel
  has browser debugging${ctx.hasCsharp ? ' and attaching to the API' : ''}.
- **${ctx.wordpress ? 'PhpStorm' : 'Rider'}**: the run configurations in \`.run/\` show up automatically.

## Before you commit

Git hooks check every commit: the message format, secrets, formatting and lint errors in what you changed.
If one stops you, its message says what to fix. [The details](git-workflow.md).
`,
	};
}

function secrets(ctx: Context): Doc {
	const apps = ctx.answers.apps.map((app) => `\`${app.name}\``).join(', ');
	return {
		file: 'secrets.md',
		title: 'Secrets',
		summary: 'passwords and keys: where they live and how to change them',
		body: `
Secrets never go in this repository. They live, encrypted, in the team's shared \`team-secrets\` repository: one
file per app and environment, like \`${ctx.answers.name}/dev/${ctx.answers.apps[0]?.name ?? 'app'}.json\`.

Everyone on the team has a personal key. Files are encrypted for every member's key, so any member can read them
and nobody else can, including GitHub.

## Daily use

| You want to | Run |
|---|---|
| Get the latest secrets | \`just secrets-sync\` |
| Change or add one | \`just secrets-edit <app>\` (apps: ${apps}) |
| See who has access | \`just secrets-members\` |

\`secrets-sync\` puts each value where its app reads it:

${secretDestinations(ctx).join('\n')}

## Adding a teammate

They run \`./geek secrets setup\` and send you the line it prints. You run it. That's all: it re-encrypts every
file for them, too.

When someone leaves: \`just secrets-members remove <name>\`, then change the secrets they could read.
Removing their key stops future access, not what they already saw.

## Staging and production

They're never synced onto a machine: a local app pointed at the production database is one typo away from
deleting real data. Instead, they're edited in team-secrets and sent to GitHub:

| You want to | Run |
|---|---|
| Create or change them | \`just secrets-edit <app> staging\` (opens with dev's keys, values empty) |
| Send them to GitHub | \`just secrets-push staging\` |

\`secrets-push\` puts each app's values into the repository's GitHub environment of the same name, as one secret
holding its JSON: ${ctx.answers.apps.map((app) => `\`${githubSecretName(app.name)}\``).join(', ')}. ${
			deploys(ctx.answers)
				? '[Deploying](deploy.md) hands them to the apps from there.'
				: `A deploy job reads them with \`environment: staging\` and \`\${{ secrets.${githubSecretName((ctx.backends[0] ?? ctx.answers.apps[0])?.name ?? 'api')} }}\`.`
		} Push again after every change: GitHub keeps its own copy.

## Adding a new setting

Add the value with \`just secrets-edit\`, list the key in ${ctx.hasCompose ? '`.env.example` or ' : ''}the app's example config, and use it in code.
\`secrets-sync\` warns everyone whose secrets miss a listed key.
`,
	};
}

function api(ctx: Context): Doc {
	const backend = ctx.backends[0]!;
	const dir = ctx.csharp.projectDir(backend);
	const ui = backend.options.apiUi === 'scalar' ? 'Scalar' : 'Swagger UI';
	const uiPath = backend.options.apiUi === 'scalar' ? '/scalar' : '/swagger';
	const style =
		backend.options.apiStyle === 'controllers' ? 'controllers' : 'minimal API endpoints';
	return {
		file: 'api.md',
		title: 'The API',
		summary: `the ASP.NET API in ${appDir(backend)}/`,
		body: `
An ASP.NET Core API with ${style}, in \`${dir}\`. While it runs, ${ui} at
http://localhost:${ctx.ports.get(backend.name)}${uiPath} lists every endpoint and lets you call them.

## Feature folders

Code is grouped by feature, not by kind: everything about orders (entity, DTOs, validation, service, endpoints)
lives in \`Orders/\`. Deleting a feature means deleting one folder. \`Common/\` holds what every feature shares.

## Errors

Throw \`NotFoundException\` from a service and the client gets a proper 404. Other unhandled exceptions become a 500
without internal details. Validation failures return a 400 that lists every invalid field, keyed by its JSON name,
so a frontend can show each message next to its input.

## Settings

\`appsettings.json\` holds defaults that are safe to commit. Anything secret comes from [secrets](secrets.md).
The API refuses to start without a connection string, with a message that says how to fix it.
`,
	};
}

function web(ctx: Context): Doc {
	const app = ctx.frontends[0]!;
	if (app.framework === 'react') {
		return reactWeb(ctx, app);
	}
	if (app.framework === 'next') {
		return nextWeb(ctx, app);
	}
	if (app.framework === 'astro') {
		return astroWeb(app);
	}
	return {
		file: 'web.md',
		title: 'The web app',
		summary: `the Angular app in ${appDir(app)}/`,
		body: `
A current Angular app: standalone components, signals, no zone.js. Code lives in \`${appDir(app)}/src/app/\`:

| Folder | What goes there |
|---|---|
| \`features/\` | One folder per feature, each lazily loaded by its route |
| \`core/\` | App-wide services: the API client, runtime config |
| \`shared/\` | Components and helpers used by several features |

## Runtime config

Settings come from \`/config.json\` when the app starts, not from the build. The same build can then go to every
environment. Locally \`just secrets-sync\` writes the file; \`public/config.example.json\` lists the keys.
Everything in it reaches the browser, so it's for URLs and flags, never secrets.
${
	ctx.backends.length > 0
		? `
## Calling the API

Requests to \`/api\` go to the API: locally through \`proxy.conf.json\`, so there's no CORS to configure. Use
\`ApiClient\` from \`core/\`, which checks every path and body against [the contract](contract.md).
`
		: ''
}${
			app.options.uiLibrary === 'spartan'
				? `
## Components

[Spartan UI](https://spartan.ng) is shadcn/ui for Angular. Its behaviour (focus, keyboard, ARIA) comes from the
\`@spartan-ng/brain\` package; the styled components are your code, in \`libs/ui/\`, imported as
\`@spartan-ng/helm/<name>\`. Change them freely.

Add more with \`just spartan dialog\` (any name from the Spartan site). Colors and radius are CSS variables in
\`src/styles.css\`: restyle the app there, not in each component. Form fields go in \`<hlm-field>\`, which links
each error message to its input for screen readers.
`
				: ''
		}`,
	};
}

function reactWeb(ctx: Context, app: ReactApp): Doc {
	const shadcn = app.options.uiLibrary === 'shadcn';
	return {
		file: 'web.md',
		title: 'The web app',
		summary: `the React app in ${appDir(app)}/`,
		body: `
A React single-page app built with Vite, routed with React Router. Code lives in \`${appDir(app)}/src/\`:

| Folder | What goes there |
|---|---|
| \`app/features/\` | One folder per feature, each page lazily loaded by its route in \`app/app.tsx\` |
| \`app/\` | App-wide code: the router, runtime config${ctx.contract ? ', the API client' : ''} |${
			shadcn
				? `
| \`components/ui/\` | [shadcn/ui](https://ui.shadcn.com) components. They're your code: change them freely |`
				: ''
		}

## Runtime config

Settings come from \`/config.json\` when the app starts, not from the build. The same build can then go to every
environment. Locally \`just secrets-sync\` writes the file; \`public/config.example.json\` lists the keys.
Everything in it reaches the browser, so it's for URLs and flags, never secrets.
${
	ctx.contract
		? `
## Calling the API

Requests to \`/api\` go to the API: locally through Vite's proxy, so there's no CORS to configure. Use \`api\` from
\`app/api-client.ts\`, which checks every path and body against [the contract](contract.md), inside
[TanStack Query](https://tanstack.com/query) hooks, which handle loading, errors and caching:

\`\`\`tsx
const orders = useQuery({
	queryKey: ['orders'],
	queryFn: async () => (await api.GET('/api/orders')).data ?? [],
});
\`\`\`

A failed call throws an \`ApiError\` carrying the API's problem details, including validation errors per field.
`
		: ''
}${
			shadcn
				? `
## Components

Add more with \`just shadcn add dialog\` (any name from the shadcn/ui site). Colors and radius are CSS variables in
\`src/styles.css\`: restyle the app there, not in each component.
`
				: ''
		}`,
	};
}

function nextWeb(ctx: Context, app: NextApp): Doc {
	const shadcn = app.options.uiLibrary === 'shadcn';
	return {
		file: 'web.md',
		title: 'The web app',
		summary: `the Next.js app in ${appDir(app)}/`,
		body: `
A Next.js app using the App Router. Pages render on the server and send finished HTML; only components marked
\`'use client'\` run in the browser. Code lives in \`${appDir(app)}/src/\`:

| Folder | What goes there |
|---|---|
| \`app/\` | One folder per route, with its \`page.tsx\` and the components only it uses |
| \`lib/\` | Shared code${ctx.contract ? ': the API client and helpers' : ''} |${
			shadcn
				? `
| \`components/ui/\` | [shadcn/ui](https://ui.shadcn.com) components. They're your code: change them freely |`
				: ''
		}

## Settings

Environment variables. \`.env.example\` lists them; \`just secrets-sync\` writes \`.env.local\` from team-secrets.
They stay on the server unless the name starts with \`NEXT_PUBLIC_\`, which builds them into browser code: never
give a secret that prefix.
${
	ctx.contract
		? `
## Calling the API

Use \`api\` from \`lib/api-client.ts\`, which checks every path and body against [the contract](contract.md). In a
page (a server component) just await it:

\`\`\`tsx
const orders = (await api.GET('/api/orders')).data ?? [];
\`\`\`

On the server it calls the API at \`API_URL\`. In the browser it calls \`/api\` on the same site, which
\`next.config.ts\` forwards to the API, so there's no CORS. Pages showing data that changes need
\`export const dynamic = 'force-dynamic'\`; after a change, \`router.refresh()\` re-renders them.
`
		: ''
}${
			shadcn
				? `
## Components

Add more with \`just shadcn add dialog\` (any name from the shadcn/ui site). Colors and radius are CSS variables in
\`src/app/globals.css\`: restyle the app there, not in each component.
`
				: ''
		}`,
	};
}

/** Matches geek's GitHubSecretName: one GitHub secret per app, holding its JSON. */
function githubSecretName(app: string): string {
	return `${app.toUpperCase().replaceAll('-', '_')}_SECRETS`;
}

function secretDestinations(ctx: Context): string[] {
	const lines: string[] = [];
	if (ctx.hasCsharp) {
		lines.push(
			'- .NET apps: [User Secrets](https://learn.microsoft.com/aspnet/core/security/app-secrets), outside the repo.',
		);
	}
	for (const app of ctx.frontends) {
		lines.push(
			app.framework === 'next' || app.framework === 'astro'
				? `- ${app.name}: \`${appDir(app)}/.env.local\`, ignored by git.`
				: `- ${app.name}: \`${appDir(app)}/public/config.json\`, ignored by git.`,
		);
	}
	if (ctx.hasCompose) {
		lines.push('- Docker: `.env`, ignored by git.');
	}
	if (ctx.wordpress && deploys(ctx.answers)) {
		lines.push(
			`- ${ctx.wordpress.name}: nowhere. It only holds staging's and production's SSH access, for [deploys](deploy.md).`,
		);
	}
	return lines;
}

const astroContent: Record<AstroApp['options']['cms'], (dir: string) => string> = {
	none: (dir) => `
## Content

Posts are Markdown files in \`${dir}/src/content/posts/\`. Their fields are checked against
\`src/content.config.ts\`, so a post missing a title fails the build instead of rendering a broken page.
`,
	sveltia: (dir) => `
## Content: Sveltia CMS

Posts are Markdown files in \`${dir}/src/content/posts/\`, edited at \`/admin\` with
[Sveltia CMS](https://github.com/sveltia/sveltia-cms). Every save is a commit, so content changes deploy like code.
The fields editors see are in \`public/admin/config.yml\`; keep them in step with \`src/content.config.ts\`.

**Locally:** with \`just dev\` running, open http://localhost:4200/admin/index.html in Chrome or Edge (the
dev server only serves it by its full name) and choose **Work with
Local Repository**, then pick this repository's folder. Changes are written straight to your files.

**On the live site:** editors sign in with GitHub, so each needs access to this repository. Set \`repo\` in
\`config.yml\` if it still says \`OWNER\`. Two ways to sign in:

- **A token**, with nothing to set up: each editor creates a fine-grained GitHub token with read and write access to
  this repository's contents and uses **Sign In Using Access Token**.
- **Sign in with GitHub**: deploy [sveltia-cms-auth](https://github.com/sveltia/sveltia-cms-auth) to Cloudflare
  Workers once (it can serve every site), and set its URL as \`base_url\` in \`config.yml\`.

The CMS script is pinned to an exact version with an integrity hash in \`public/admin/index.html\`. To update it,
change the version and the hash together (\`openssl dgst -sha384 -binary sveltia-cms.js | base64\`).
`,
	pages: (dir) => `
## Content: Pages CMS

Posts are Markdown files in \`${dir}/src/content/posts/\`, edited with [Pages CMS](https://pagescms.org). Every
save is a commit, so content changes deploy like code. The fields editors see are in \`.pages.yml\` at the
repository root; keep them in step with \`src/content.config.ts\`.

Pages CMS runs outside this site: use the hosted app at app.pagescms.org, or one self-hosted instance for all your
sites ([self-hosting](https://pagescms.org/docs/self-hosting/)). Install its GitHub App on this repository, then
invite editors by email: they don't need GitHub accounts.
`,
	sanity: (dir) => `
## Content: Sanity

Posts live in [Sanity](https://www.sanity.io), edited in the Studio at \`/admin\`. Their fields are defined in
\`src/sanity/schema/\`. Pages are built from the content at build time, so a published change appears after the
next build; set up a Sanity webhook that triggers your deploy to make that automatic.

**Connecting it the first time:**

1. Create a project at [sanity.io/manage](https://www.sanity.io/manage) with a \`production\` dataset.
2. \`just secrets-edit ${dir}\` and set \`PUBLIC_SANITY_PROJECT_ID\`. Everyone gets it with \`just secrets-sync\`.
3. In the project's API settings, add http://localhost:4200 and the live site's URL as CORS origins, with
   credentials allowed, so the Studio can sign in.

Until step 2, the site builds and shows no posts, which keeps CI green from the first commit.
`,
};

function astroWeb(app: AstroApp): Doc {
	const daisy = app.options.uiLibrary === 'daisyui';
	const components = daisy
		? '\n\nComponents are styled with [daisyUI](https://daisyui.com) classes (`btn`, `card`, `navbar`…) on top of Tailwind.'
		: '';
	return {
		file: 'web.md',
		title: 'The website',
		summary: `the Astro site in ${appDir(app)}/`,
		body: `
A static site built with [Astro](https://astro.build): every page is rendered to HTML at build time and ships no
JavaScript unless a component asks for it. Code lives in \`${appDir(app)}/src/\`:

| Folder | What goes there |
|---|---|
| \`pages/\` | One file per route; \`[slug].astro\` builds one page per post |
| \`layouts/\` | Page shells: header, \`<head>\`, styles |
| \`lib/\` | TypeScript helpers |${components}
${astroContent[app.options.cms](appDir(app))}
## Settings

Environment variables, listed in \`.env.example\` and written to \`.env.local\` by \`just secrets-sync\`. Only names
starting with \`PUBLIC_\` reach the browser.
`,
	};
}

function contract(ctx: Context): Doc {
	const backend = ctx.backends[0]!;
	return {
		file: 'contract.md',
		title: 'The API contract',
		summary: 'how the frontend knows exactly what the API accepts and returns',
		body: `
The C# code is the source of truth. Every build of the API writes its OpenAPI description to
\`libs/api-client/openapi.json\`, and a script turns that into TypeScript types in \`libs/api-client/src/schema.ts\`.
The frontend's \`ApiClient\` uses those types, so when a DTO changes, every call that no longer fits fails to compile.

\`\`\`
C# DTOs ──build──▶ openapi.json ──generate──▶ schema.ts ──▶ ApiClient in the frontend
\`\`\`

## In practice

- \`just dev\` watches all of it: save a C# file, and the types update a moment later.
- Without \`just dev\`: \`just contract\`.
- Both generated files are committed, so you can review API changes in a pull request like any other diff.
  The pre-commit hook and CI both fail when they're out of date.

## Nullability is part of the contract

| C# | TypeScript |
|---|---|
| \`string Name\` | \`name: string\` |
| \`string? Notes\` | \`notes: string \\| null\` |
| \`int? Quantity = null\` (record parameter) | \`quantity?: number \\| null\` |

\`Common/ApiContract.cs\` in ${backend.name} makes the API behave exactly as these types say: it rejects a missing
required property and \`null\` for a non-nullable one, instead of quietly using a default.
`,
	};
}

function database(ctx: Context): Doc {
	const migrations = ctx.hasCsharp
		? `
## Changing the schema

Change an entity, then \`just migration-add DescribeTheChange\`. Read the generated migration before committing it:
EF sometimes reads a rename as drop-and-add, which loses data. The API applies new migrations when it starts in
Development. Once a migration is pushed, never edit it; add another.
`
		: '';
	const engine = ctx.sql ? databaseLabels[ctx.sql] : undefined;
	const sections: string[] = [];
	if (ctx.sql === 'sqlite') {
		sections.push(`SQLite keeps the whole database in one file, \`${ctx.vars['projectSnake']}.db\` next to the API project, ignored by
git. Nothing to start or install. To start fresh, stop the API and delete the file; the next start recreates it.

SQLite suits small sites and prototypes. If you outgrow it, moving to PostgreSQL or SQL Server means changing the EF
provider and creating the migrations again.`);
	}
	if (ctx.sql === 'postgres' || ctx.sql === 'sqlserver') {
		sections.push(`Locally, ${engine} runs in Docker (\`compose.yaml\`), reachable only from your own machine. Its password is a
[secret](secrets.md) like any other.${ctx.sql === 'sqlserver' ? '\n\nSQL Server only ships for x86-64. On Apple silicon Docker emulates it, so it starts slowly and runs slower.' : ''}`);
	}
	const rows: string[] = [];
	if (ctx.hasCompose) {
		rows.push(
			'| `just db-up` / `just db-down` | Start / stop the Docker services. `just dev` starts them for you |',
		);
	}
	if (ctx.sql === 'postgres') {
		rows.push('| `just db-shell` | A `psql` prompt |');
	}
	if (ctx.sql === 'sqlserver') {
		rows.push('| `just db-shell` | A `sqlcmd` prompt |');
	}
	if (ctx.hasRedis) {
		rows.push('| `just redis-shell` | A `redis-cli` prompt |');
	}
	if (ctx.hasCompose) {
		rows.push('| `just db-reset` | Delete all local data and start empty. It asks first |');
	}
	if (rows.length > 0) {
		sections.push(`| Command | |\n|---|---|\n${rows.join('\n')}`);
	}
	if (ctx.hasRedis) {
		sections.push(`${ctx.hasDatabase ? '## Redis\n\n' : ''}Redis runs in Docker next to the API as a cache, without a volume: restarting it starts empty. The API reaches it
through \`IDistributedCache\`. Without a \`Redis\` connection string (in tests, or builds) it caches in memory
instead, so nothing needs Redis to run.`);
	}
	const parts = [engine, ctx.hasRedis ? 'Redis' : undefined].filter(Boolean).join(' and ');
	return {
		file: 'database.md',
		title: ctx.hasDatabase ? 'The database' : 'Redis',
		summary: `${parts} for local development`,
		body: `
${sections.join('\n\n')}
${ctx.hasDatabase ? migrations : ''}`,
	};
}

function auth(ctx: Context): Doc {
	const name = ctx.answers.name;
	const spas = ctx.frontends.filter(
		(app) => app.framework === 'angular' || app.framework === 'react',
	);
	const nexts = ctx.frontends.filter((app) => app.framework === 'next');
	const api = ctx.backends.map((app) => `\`${app.name}\``).join(', ');
	const example = hasExample(ctx);

	const browser: string[] = [];
	if (spas.length > 0) {
		browser.push(
			`- ${spas.map((app) => `\`${app.name}\``).join(', ')}: the browser signs in ${
				ctx.auth === 'oidc'
					? 'with [oidc-client-ts](https://github.com/authts/oidc-client-ts) (code flow with PKCE)'
					: 'with [supabase-js](https://supabase.com/docs/reference/javascript)'
			} and sends the access token with each API call. The code is in \`src/app/${spas.some((app) => app.framework === 'angular') ? 'core/' : ''}auth.ts\`.`,
		);
	}
	if (nexts.length > 0) {
		browser.push(
			`- ${nexts.map((app) => `\`${app.name}\``).join(', ')}: the Next.js server signs in ${
				ctx.auth === 'oidc'
					? 'with [openid-client](https://github.com/panva/openid-client) and keeps the tokens in an encrypted, httpOnly cookie'
					: 'with [@supabase/ssr](https://supabase.com/docs/guides/auth/server-side/nextjs), with the session in cookies'
			}. Scripts in the page never see a token: browser calls to \`/api\` go through \`src/app/api/[...path]/route.ts\`, which adds it. \`src/proxy.ts\` refreshes tokens before they expire.`,
		);
	}

	const protect = `## Protecting an endpoint

The API checks every token itself, whatever the frontend did. ${
		example
			? 'In the example, anyone can list products; adding, changing and deleting them needs a signed-in user. '
			: ''
	}Mark an endpoint with ${
		ctx.backends.some((app) => app.options.apiStyle === 'controllers')
			? '`[Authorize]` (controllers)'
			: '`.RequireAuthorization()`'
	} to require one. Read the user from \`User\`: \`User.FindFirstValue("sub")\` is their stable ID.

API tests sign in without a provider: \`factory.CreateSignedInClient()\` gives a client the API treats as signed in,
and \`CreateClient()\` one that isn't. See \`TestAuthentication.cs\` in the tests project.`;

	if (ctx.auth === 'oidc') {
		const config: string[] = [];
		if (ctx.hasCsharp) {
			config.push(
				`- ${api}: \`Auth:Authority\` (the issuer URL) and \`Auth:Audience\` (what the provider puts in \`aud\`).`,
			);
		}
		for (const app of spas) {
			config.push(
				`- \`${app.name}\`: \`auth.authority\` and \`auth.clientId\` in \`config.json\`.`,
			);
		}
		for (const app of nexts) {
			config.push(
				`- \`${app.name}\`: \`OIDC_ISSUER\`, \`OIDC_CLIENT_ID\` and a random \`SESSION_SECRET\` (\`openssl rand -hex 32\`).`,
			);
		}
		return {
			file: 'auth.md',
			title: 'Sign-in',
			summary: 'who can do what, Keycloak locally, and a real provider in production',
			body: `
Users sign in with [OpenID Connect](https://openid.net/developers/how-connect-works/), the standard that Keycloak,
Microsoft Entra ID, Auth0, Okta, Google and most others speak. The app never sees a password: the provider checks
it and hands out a short-lived access token, which the API checks on every call.

${browser.join('\n')}

## Locally: Keycloak

\`just dev\` starts [Keycloak](https://www.keycloak.org) in Docker with the \`${name}\` realm from
\`keycloak/realm.json\`. Sign in as **alice** / **alice** or **bob** / **bob**.

\`just keycloak\` opens its admin console: the user is \`admin\`, the password is \`KEYCLOAK_ADMIN_PASSWORD\` in
\`.env\`. Changes made there last until Keycloak's container is recreated (\`just db-down\` and up again). To keep a
change for the whole team, put it in \`realm.json\`: export the realm from the console (Realm settings, Action,
Partial export) or edit the file, then restart Keycloak.

${protect}

## In production

Use any OpenID Connect provider: a hosted Keycloak, or one your organisation already has. Create two things there:

1. A public client for the frontend, with PKCE, its sign-in redirect URL${spas.length > 0 || nexts.length > 0 ? ` (\`https://your-site/auth/callback\`)` : ''} and its site as the
   sign-out redirect.
2. An audience for the API, so tokens meant for it say so in \`aud\` (in Keycloak, an audience mapper on the client,
   as in \`realm.json\`).

Then point each app at it, in that environment's [secrets](secrets.md):

${config.join('\n')}
`,
		};
	}

	const config: string[] = [];
	if (ctx.hasCsharp) {
		config.push(`- ${api}: \`Supabase:Url\`.`);
	}
	for (const app of spas) {
		config.push(
			`- \`${app.name}\`: \`supabase.url\` and \`supabase.publishableKey\` in \`config.json\`.`,
		);
	}
	for (const app of nexts) {
		config.push(`- \`${app.name}\`: \`SUPABASE_URL\` and \`SUPABASE_PUBLISHABLE_KEY\`.`);
	}
	return {
		file: 'auth.md',
		title: 'Sign-in',
		summary: 'who can do what, and connecting the Supabase project',
		body: `
Users sign in with [Supabase Auth](https://supabase.com/docs/guides/auth): Supabase stores the accounts and checks
passwords, and hands out a short-lived access token that the API checks on every call, against the project's
public keys.

${browser.join('\n')}

## Connecting the Supabase project

Until it's connected, everything works signed out, and trying to sign in says so.

1. Create a project at [supabase.com](https://supabase.com/dashboard) (free for small projects). One per
   environment keeps test users out of production.
2. In **Project Settings, API Keys**, copy the project URL and the **publishable** key. Both are safe in a browser;
   never use the secret key in a frontend.
3. Put them in the [secrets](secrets.md) with \`just secrets-edit <app>\`:

${config.join('\n')}

4. \`just secrets-sync\`, then restart \`just dev\`.
5. Add a user in **Authentication, Users**, and sign in as them.

The project must sign tokens with an asymmetric key (the default for new projects; see **Authentication, JWT Keys**),
because the API checks them against the public keys at \`/auth/v1/.well-known/jwks.json\`.

${protect}
`,
	};
}

function testDatabase(ctx: Context): string {
	if (ctx.sql === 'sqlite') {
		return ', against a throwaway SQLite file';
	}
	if (ctx.sql) {
		return `, against a real ${databaseLabels[ctx.sql]} that Testcontainers starts in Docker`;
	}
	return '';
}

function testing(ctx: Context): Doc {
	const parts: string[] = [];
	if (ctx.hasCsharp) {
		parts.push(`## API tests

xUnit tests that call the real API over HTTP${testDatabase(ctx)}.
They test what clients see (status codes, bodies, validation), so refactoring inside the API doesn't break them.
${ctx.sql === 'postgres' || ctx.sql === 'sqlserver' ? "\nDocker must be running. If it isn't, the tests say so instead of failing with a stack trace.\n" : ''}`);
	}
	if (ctx.frontends.length > 0) {
		parts.push(`## Frontend tests

${
	ctx.frontends[0]!.framework === 'angular'
		? 'Vitest, through \`ng test\`. Put \`thing.spec.ts\` next to \`thing.ts\`.'
		: 'Vitest with Testing Library. Put \`thing.test.tsx\` next to \`thing.tsx\`, and query the page the way a user\nsees it (\`getByRole\`, \`getByLabelText\`).'
}

## End-to-end tests

Playwright drives Chromium through whole user flows: \`just test-e2e\`. It starts whatever isn't running yet.
Keep these few and focused on flows; details belong in the faster tests above.`);
	}
	return {
		file: 'testing.md',
		title: 'Testing',
		summary: 'what each kind of test is for and how to run it',
		body: `
\`just test\` runs the unit and API tests. \`just check\` runs them along with everything else CI does.

${parts.join('\n')}
`,
	};
}

function gitWorkflow(ctx: Context): Doc {
	const [dev, ...promoted] = ctx.answers.branches;
	const named = promoted.map((branch) => `**${branch}**`).join(' and ');
	const promote = promoted.map((branch) => `\`just promote ${branch}\``).join(' and\n  ');
	return {
		file: 'git-workflow.md',
		title: 'Git workflow',
		summary: 'branches, commits, pull requests and releases',
		body: `
## Branches

\`\`\`
feature/x ──▶ ${ctx.answers.branches.join(' ──▶ ')}
\`\`\`

- **${dev}**: where work comes together. Small fixes can be committed here directly.
- **feature branches**: anything bigger. Merge back with \`just merge feature/x\` (squashes it into one commit),
  or open a pull request with \`just pr\` when you want a review or CI first.${
		promoted.length > 0
			? `
- ${named}: never committed to directly. ${promote}
  ${promoted.length > 1 ? 'open a pull request, wait for CI and merge it' : 'opens a pull request, waits for CI and merges it'}, keeping each promotion as a merge commit.`
			: ''
  }

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org): \`type(scope): what changed\`, like
\`feat(web): add password reset page\`. If a message doesn't fit, the hook shows the format, the allowed types and
scopes, and examples. Settings are in \`.githooks/config\`.

## What the hooks check

Before every commit: no commits to protected branches, no secret files or keys, no leftover \`debugger\` or \`.only\`,
and formatting and lint on the files you changed${ctx.contract ? ', plus an up-to-date API contract' : ''}.
Each check is a small file in \`.githooks/pre-commit.d/\`; add your own there.

In an emergency, \`--no-verify\` skips them. CI still runs.
`,
	};
}

function ci(ctx: Context): Doc {
	return {
		file: 'ci.md',
		title: 'CI',
		summary: 'what runs on pull requests, and the weekly vulnerability check',
		body: `
GitHub Actions runs on every pull request${ctx.answers.extras.tests && ctx.frontends.length > 0 ? ', in two jobs' : ''}:

- **check**: \`just check\`, the same command you run locally. If it passes on your machine, it passes here.${ctx.answers.extras.tests && ctx.frontends.length > 0 ? '\n- **e2e**: the Playwright tests in Chromium. On failure, the report is attached to the run.' : ''}

Changes that only touch \`docs/\` or Markdown skip CI.${
			serverDockerfiles(ctx).length > 0
				? '\n\nPromotions to staging and production also build the [deploy](deploy.md) images (**image**), so a broken\n`Dockerfile` shows up here rather than on the server.'
				: ''
		}

## Vulnerable dependencies

Every Monday a workflow scans all packages. If any has a known vulnerability, it opens one issue listing them (or
updates the open one), and closes it once everything is fixed. There are no automatic update pull requests:
update in small groups with \`just outdated\` and \`just audit\`.

Actions are pinned to commit hashes, so a compromised tag can't change what runs. Update them deliberately.
`,
	};
}

function adrs(ctx: Context): { slug: string; text: string }[] {
	const date = new Date().toISOString().slice(0, 10);
	const list = [
		{
			slug: 'record-decisions',
			text: `# 1. Record decisions

${date} · Accepted

## Context

Months from now, someone will ask why things are the way they are. Without a record, the answer is lost, or lives
in one person's head.

## Decision

Each significant decision gets a short file here: the context, the decision, and what follows from it. Number them
in order. Never rewrite an old one; when a decision changes, add a new file that replaces it and say so in both.

## Consequences

It costs ten minutes per decision. In return, nobody has to guess, and nobody re-argues settled questions without
new information.
`,
		},
		{
			slug: 'one-repository',
			text: `# 2. All apps in one repository

${date} · Accepted

## Context

The project has ${ctx.answers.apps.length === 1 ? 'one app now, and may grow more' : `${ctx.answers.apps.length} apps`}. Separate repositories would mean
coordinating changes across them, and keeping tooling in sync in each.

## Decision

One repository. Apps live in \`apps/\` (${ctx.answers.apps.map((app) => `\`${appDir(app)}/\``).join(', ')}), shared code in
\`libs/\`. One \`justfile\` is the entry point for every command, whatever the language.

## Consequences

A change that spans apps is one commit and one pull request. CI checks everything together, which takes longer as
the project grows.
`,
		},
		{
			slug: 'team-secrets',
			text: `# 3. Secrets in an encrypted shared repository

${date} · Accepted

## Context

Every developer needs the same development secrets. Sending them over chat leaks them; a paid secrets manager is one
more account for a small team.

## Decision

Secrets live in a separate \`team-secrets\` repository, encrypted with [sops](https://github.com/getsops/sops) and
[age](https://age-encryption.org) for every member's personal key. \`geek\` decrypts them and puts each value where its
app reads it.

## Consequences

Access is managed by adding and removing keys. Staging and production secrets go to GitHub environments instead of
developers' machines. Removing someone stops future
access only; secrets they could read
must be changed.
`,
		},
	];
	if (ctx.wordpress) {
		list.push({
			slug: 'wordpress-only-our-code',
			text: `# ${list.length + 1}. Only our own code of the WordPress site is in git

${date} · Accepted

## Context

WordPress and its plugins update themselves from wp-admin, and the client keeps the site running after us,
updates included. Managing them with Composer would make every update a developer's job.

## Decision

Git holds our theme, our plugin and the list of plugins the site uses (\`site.json\`). WordPress, the plugins and
the content live on each site and are managed in its wp-admin. Deploys copy only our theme and plugin.

## Consequences

The client can update and add plugins without us. Sites can drift apart (another plugin version, a plugin only
production has), so check staging matches production before testing something there.
`,
		});
	}
	if (ctx.contract) {
		list.push({
			slug: 'contract-from-csharp',
			text: `# ${list.length + 1}. The API contract comes from the C# code

${date} · Accepted

## Context

The frontend and the API must agree on every request and response. Hand-written TypeScript types drift from the C#
code without anyone noticing, until something breaks at runtime.

## Decision

The C# DTOs are the source of truth. Builds generate OpenAPI, and from it TypeScript types that the frontend's API
client uses. Both generated files are committed, and CI fails when they're out of date.

## Consequences

A breaking API change fails the frontend build immediately. Contract changes show up in pull requests as readable
diffs. Generating needs a .NET build, so the contract can't be changed from the frontend side.
`,
		});
	}
	return list;
}
