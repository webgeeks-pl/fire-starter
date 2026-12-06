# geek

geek is the tool every generated project runs, day to day: `just` recipes call it for anything more than a
one-liner. It's a single Go binary with sops and age built in, so a project needs nothing installed to handle
secrets.

## How a project gets it

Each project has a small launcher, `./geek` (`geek.cmd` on Windows), and pins a version in `geek.json`. On first
use the launcher downloads that release from GitHub into a per-user cache, checks it against the release's
`checksums.txt`, and runs it. Projects on different versions coexist; nothing is installed on the PATH.

|                               | Linux                         | macOS                                             | Windows                       |
| ----------------------------- | ----------------------------- | ------------------------------------------------- | ----------------------------- |
| Binaries, team clones, skills | `~/.cache/webgeeks/`          | `~/Library/Caches/webgeeks/`                      | `%LOCALAPPDATA%\webgeeks\`    |
| Your secrets key              | `~/.config/sops/age/keys.txt` | `~/Library/Application Support/sops/age/keys.txt` | `%APPDATA%\sops\age\keys.txt` |

The key is where sops itself looks, so the `sops` command line and geek can be used side by side.

## team-secrets

```
team-secrets/
├── members.txt          name and public key per line: who can decrypt
├── .sops.yaml           generated from members.txt, for the sops command line
└── <project>/<env>/<app>.json
```

Each file is sops-encrypted JSON in the same shape as `appsettings.json`. geek writes exactly what `sops --encrypt`
writes, and the tests check that against the real sops binary.

Every membership change re-encrypts every file with a new data key, so a removed member's key opens nothing
written afterwards.

Only `dev` is synced onto machines. `geek secrets push <env>` copies an environment into the GitHub environment
of the same name instead, one secret per app (`API_SECRETS` for `api`) holding its JSON, for deploy workflows.
The values go to `gh`'s stdin and never touch disk.

`geek.json` says where each app's secrets go:

| Type                  | Writes                                                       |
| --------------------- | ------------------------------------------------------------ |
| `dotnet-user-secrets` | the .NET User Secrets file for the project's `UserSecretsId` |
| `json`                | a JSON file, e.g. a frontend's `public/config.json`          |
| `dotenv`              | keys in a `.env` file, keeping its other lines               |
| `deploy`              | nothing: only for deploys, never synced onto machines        |

When a new environment of a `deploy` target is saved with `SSH_KEY` empty, geek makes an ed25519 key pair for it,
puts both halves in the file and prints the public one, to add on the hosting. Emptying `SSH_KEY` again replaces it.
So the private key only ever exists in team-secrets and the GitHub environment.

## Skills

Agent skills live in [team-skills](https://github.com/webgeeks-pl/team-skills), not in projects. Its `catalog.json`
groups them into categories: our own skills, kept in that repository, and third-party ones, each pinned to a
reviewed commit of its source. A project's `geek.json` names the categories it uses and the team-skills commit it
was set up with:

```json
"skills": {
	"repo": "git@github.com:webgeeks-pl/team-skills.git",
	"commit": "471f4f2…",
	"categories": ["angular", "aspnet", "motion"],
	"vars": { "angularDir": "apps/web", "apiDir": "apps/api/src/Shop.Api" }
}
```

`geek skills sync` (part of `just install`) copies them into `.claude/skills/` for Claude Code and `.agents/skills/`
for Codex and Gemini CLI; GitHub Copilot and OpenCode read both. Copies, not links: not every agent follows links,
and Windows needs extra rights to make them. Our own skills get their `<%= placeholders %>` filled from `vars`;
third-party ones are copied as they are.

Each folder gets a `.gitignore` listing what geek put there, which is also how the next sync knows what to replace.
A project's own skills can sit next to them and be committed; geek refuses to overwrite one with the same name.

Third-party repositories are fetched at their pinned commit with only the catalog's folders (a sparse, single-commit
`git fetch`), since some are a gigabyte and their skills a few files. A commit never changes, so each checkout is
kept in the cache and shared by every project.

Without access to team-skills, sync warns and carries on: nobody is blocked from installing a project. `geek skills
update` moves `geek.json` to team-skills' latest commit, shows what changed, and syncs; commit `geek.json` so the
team gets the same skills.

### Adding a third-party skill

```sh
just skills-add greensock/gsap-skills --category motion
just skills-add MengTo/Skills/agent-skills/web-design --skill cinematic-scroll-storytelling --category motion
just skills-add https://github.com/getsentry/skills/tree/main/skills/gha-security-review --category security
```

It takes what `npx skills add` takes, a GitHub page's address, or any git URL. It doesn't copy the skill anywhere:
it pins the repository's current commit (or `--ref`) in team-skills' `catalog.json`, pushes that, and moves this
project to the new commit. Before pinning it prints every chosen skill's `SKILL.md` and files, marking scripts, and
asks: a skill is instructions an agent follows, and a pin says someone read them. `--yes` skips the question, for
when you read them another way.

Several skills in the repository? It asks which, or takes `--skill name` (repeatable). Choosing every skill in a
folder pins the folder, as the catalog does for `skills`. A new category needs `--label`, the text the starter shows.
It refuses a skill whose name another category already has, since any two categories can meet in a project, and one
the catalog already pins: moving a pin is a hand edit, after reading what changed.

## Code tour

| Package                                        |                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `internal/vault`                               | age keys, sops encryption and decryption                                       |
| `internal/secrets`                             | the team-secrets clone, members, `setup`/`sync`/`edit`/`push`/`members`/`init` |
| `internal/skills`                              | the team-skills clone, third-party checkouts, `sync`/`update`/`list`/`add`     |
| `internal/dev`                                 | `geek dev` and `geek wait`                                                     |
| `internal/procs`                               | starting and stopping process trees, per OS                                    |
| `internal/hook`                                | the Claude Code hooks                                                          |
| `internal/doctor`, `clean`, `check`, `gitflow` | the remaining commands                                                         |

```sh
cd geek && go test ./...
SOPS_BIN=/path/to/sops go test ./internal/vault/   # also checks compatibility with the sops command line
```
