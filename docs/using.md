# Using the starter

```sh
pnpm create @webgeeks/starter            # asks everything
pnpm create @webgeeks/starter my-app -y  # defaults: Angular + ASP.NET + PostgreSQL, with an example
```

It asks for a name, whether to start with an example or clean, then your apps one at a time. Two or more apps
make a monorepo; there's no separate question for it. Each app shows its defaults on one line: take them, or
choose **Customize** to change them. Then databases, extras, and GitHub. The summary at the end lets you edit any
answer before anything is created.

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

Things that mustn't be in a public npm package (GitHub accounts, collaborators, the team-secrets URL) live in
`~/.config/webgeeks/starter.json` (`%APPDATA%\webgeeks\starter.json` on Windows), or in a preset:

```json
{
	"github": { "owner": "team-account", "collaborators": ["friend"] },
	"secrets": { "repoUrl": "git@github.com:team-account/team-secrets.git" }
}
```

The starter asks for collaborators once and saves them there. The account `gh` is logged in with is always added.
