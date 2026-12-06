# Using the starter

```sh
pnpm create @webgeeks-pl/starter            # asks everything
pnpm create @webgeeks-pl/starter my-app -y  # defaults: Angular with Spartan UI + ASP.NET + PostgreSQL, with an example
```

`npm create`, `yarn create` and `bun create` work too. Which package manager the new project uses is a question of
its own, not which one ran the starter.

It asks for a name, whether to start with an example or clean, then your apps one at a time. Two or more apps
make a monorepo; there's no separate question for it. Each app shows its defaults on one line: take them, or
choose **Customize** to change them. Then databases, sign-in, the package manager, extras, skills for AI agents,
and GitHub. The summary at the end lets you edit any answer before anything is created.

## What it can make

|           | Choices                                                                                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend  | Angular (Tailwind with or without Spartan UI, CSS or SCSS) · React with Vite or Next.js (Tailwind with or without shadcn/ui, or CSS)                                                                                 |
| Website   | Astro, with content from Sveltia CMS, Pages CMS, Sanity or plain Markdown (Tailwind with or without daisyUI, or CSS)                                                                                                 |
| Backend   | ASP.NET (controllers or minimal APIs; Scalar or Swagger UI)                                                                                                                                                          |
| WordPress | A site or WooCommerce shop: our child theme and plugin, free plugins for Polish shops (Przelewy24, Furgonetka, Omnibus, cookies, SEO…), and React blocks if you want them                                            |
| Database  | PostgreSQL, SQL Server or SQLite, plus Redis as a cache                                                                                                                                                              |
| Sign-in   | OpenID Connect (with Keycloak in Docker locally) or Supabase, for Angular, React and Next.js with an API                                                                                                             |
| Packages  | pnpm, npm, Yarn or Bun for the JavaScript apps (Node runs them either way)                                                                                                                                           |
| Deploy    | Staging and production: the API on your own servers through a GitHub runner on each, with the database there (backed up) or managed; each frontend there too, or on Vercel or Cloudflare (Next.js: server or Vercel) |

A frontend and a backend together get a typed API contract between them. The example is a small
Products feature on both sides; it needs a backend with a database, so without one the apps start clean.
With sign-in, anyone can see the products and signed-in users can change them.
An Astro site gets its content from the CMS instead of the API, and its example is a small blog.

WordPress is offered as the first app and is then the whole project. Git holds only our theme and plugin and a list of
plugins; WordPress itself, the other plugins and the content live on each site. Locally it runs in Docker
(`just setup` installs everything, `just dev` runs it), checks use WordPress's coding standards, and a deploy copies
the theme and plugin to the hosting over SSH. Plugins that aren't on wordpress.org, like Przelewy24's, are downloaded
by hand; the project's `docs/wordpress.md` says from where.

## What you need

Node 22.18 or newer to run the starter. The generated project needs whatever its apps need (Node 24.15+, .NET 10,
Docker); the starter warns about anything missing before it asks a single question.

## Flags

| Flag                 |                                                                           |
| -------------------- | ------------------------------------------------------------------------- |
| `--yes`, `-y`        | Use defaults for everything not given                                     |
| `--config <file>`    | Read answers from JSON (any subset of the answers; the rest are defaults) |
| `--preset <git url>` | Read team settings from `starter.json` in a private repository            |
| `--dry-run`          | List the files and commands, write nothing                                |

## Your settings

Things that mustn't be in a public npm package (GitHub accounts, collaborators, the team repositories) live in
`~/.config/webgeeks/starter.json` (`%APPDATA%\webgeeks\starter.json` on Windows), or in a preset:

```json
{
	"github": { "owner": "team-account", "collaborators": ["friend"] },
	"secrets": { "repoUrl": "git@github.com:team-account/team-secrets.git" }
}
```

Before any question, the starter checks that `gh` is logged in to the account new repositories go to, with the
right to create private ones. The first time, it asks which account that is: one `gh` is logged in to, another
(it runs `gh auth login` for it, then switches `gh` back to the account you had active), or none. It saves the
answer there. When the saved account isn't logged in, it offers the login, another account just this once, or no
repository.

It checks the other tools too, and offers to install a missing one with the computer's own package manager: Homebrew
on macOS, winget on Windows, and dnf, apt or pacman on Linux, which ask for your password. git and just before the
first question; after the questions, only what the chosen apps need: Node 24.15 or newer for JavaScript apps (it says
how to update it, since Node runs the starter itself), the .NET SDK for an API, and Docker when the project runs
anything in it. Without `gh`, the project is created without a GitHub repository; without Docker, it's created, and
Docker is needed before `just setup`.

The starter asks for collaborators once and saves them there. The account `gh` is logged in with is always added.
Collaborators get an email invitation, except accounts also logged in to `gh` on your machine (`gh auth login`
adds a second one): the starter accepts those for you.

The team-secrets repository's git URL is also asked once and saved there. Left empty, the project gets no
team-secrets: nothing is stored, and passwords like the local database's go into `.env` by hand. To add it later, put
`"secrets": {"repo": "<git url>"}` in the project's `geek.json`.

## Skills for AI agents

With AI tooling, the starter asks which categories of skills the project uses, from the public
[team-skills](https://github.com/webgeeks-pl/team-skills) repository: our own per framework, and third-party ones like
design, motion or 3D. The ones matching your apps are ticked. In a `--config` file,
`"skills": {"categories": ["motion"]}` picks them; without it you get the ticked ones.

It's fetched over SSH, so it needs a GitHub SSH key, even though the repository is public. The project commits only
the choice, in `geek.json`, never the skills: see [geek](geek.md#skills). To use your own skills repository instead,
set `"skills": {"repoUrl": "<git url>"}` in your settings; an empty `repoUrl` turns skills off.
