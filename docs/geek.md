# geek

geek is the tool every generated project runs, day to day: `just` recipes call it for anything more than a
one-liner. It's a single Go binary with sops and age built in, so a project needs nothing installed to handle
secrets.

## How a project gets it

Each project has a small launcher, `./geek` (`geek.cmd` on Windows), and pins a version in `geek.json`. On first
use the launcher downloads that release from GitHub into a per-user cache, checks it against the release's
`checksums.txt`, and runs it. Projects on different versions coexist; nothing is installed on the PATH.

|                                     | Linux                         | macOS                                             | Windows                       |
| ----------------------------------- | ----------------------------- | ------------------------------------------------- | ----------------------------- |
| Binaries and the team-secrets clone | `~/.cache/webgeeks/`          | `~/Library/Caches/webgeeks/`                      | `%LOCALAPPDATA%\webgeeks\`    |
| Your secrets key                    | `~/.config/sops/age/keys.txt` | `~/Library/Application Support/sops/age/keys.txt` | `%APPDATA%\sops\age\keys.txt` |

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

## Code tour

| Package                                        |                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `internal/vault`                               | age keys, sops encryption and decryption                                       |
| `internal/secrets`                             | the team-secrets clone, members, `setup`/`sync`/`edit`/`push`/`members`/`init` |
| `internal/dev`                                 | `geek dev` and `geek wait`                                                     |
| `internal/procs`                               | starting and stopping process trees, per OS                                    |
| `internal/hook`                                | the Claude Code hooks                                                          |
| `internal/doctor`, `clean`, `check`, `gitflow` | the remaining commands                                                         |

```sh
cd geek && go test ./...
SOPS_BIN=/path/to/sops go test ./internal/vault/   # also checks compatibility with the sops command line
```
