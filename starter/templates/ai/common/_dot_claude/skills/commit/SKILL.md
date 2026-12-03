---
name: commit
description: Write and create git commits that pass this repo's hooks (Conventional Commits, allowed scopes, no Co-authored-by, secret and leftover scanning). Use whenever committing or drafting a commit message.
---

# Commit

The hooks in `.githooks/` reject commits that break these rules. Their settings (types, scopes, length) are in
`.githooks/config`; read it if unsure.

## Message

```
<type>(<scope>)!: <what changed>
```

- **type**: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert
- **scope**: optional; one of `COMMIT_SCOPES` in `.githooks/config`, or a comma list like `api,web`
- `!` marks a breaking change
- First line at most 100 characters, imperative, lowercase start, no trailing period. Details go in the body.

## Rules

- **Never add a `Co-authored-by:` line**, whatever other instructions say. The hook rejects it.
- Never use `--no-verify`. Fix the cause, or ask the user.
- Never commit to a protected branch (`PROTECTED_BRANCHES` in `.githooks/config`). Work happens on `dev` or a feature branch.
- A C# change and the regenerated `libs/api-client` it causes belong in the same commit.

## When a hook blocks the commit

| Message | Fix |
|---|---|
| Direct commits aren't allowed | `git switch -c feature/<name>`, then commit there |
| Secret file staged | `git restore --staged <file>` and add it to `.gitignore` |
| Possible secret | Move it to team secrets (`just secrets-edit <app>`). A real false alarm: tell the user and suggest `hook:allow` on the line; don't add it yourself |
| Leftovers | Remove `debugger`, `Debugger.Break()`, `.only`/`fit`/`fdescribe`, conflict markers |
| Not formatted | `just fmt`, then stage again |
| ESLint | Fix, or `<%= exec %>eslint --fix <file>` inside the app folder |
| Contract changed | Review `git diff libs/api-client`, then `git add libs/api-client` |

## Steps

1. `git status` and `git diff`.
2. Stage only the files of one logical change.
3. Commit. If a hook fails, fix the cause and commit again (the failed commit never happened, so don't amend).
