# How it works

```
questions ──▶ Answers ──▶ features ──▶ Project (in memory) ──▶ files, then commands
```

1. **`src/flow.ts`** asks the questions and produces `Answers` (`src/model.ts`). Nothing else talks to the user.
2. **`src/generate.ts`** runs each feature in `src/features/` against a shared `Context`. Features don't write
   files; they add them to a `Project`: whole files, JSON that several features merge into, lines, just recipes,
   checks and commands.
3. **`src/execute.ts`** writes the result and runs the commands (installs, the first migration, the contract, git).

Keeping everything in memory until the end is what makes `--dry-run` and the tests cheap: `generate()` is a pure
function from answers to files.

## Adding to the generated project

- A file that never changes: put it in `templates/`, with `<%= name %>` placeholders and `__name__` in paths.
  Name dotfiles `_dot_name`, because npm drops real dotfiles from packages.
- A file that depends on answers: build it in the feature's TypeScript.
- A command: `project.addRecipe()` for the justfile, `project.addCheck()` to make it part of `just check`.

## Versions

Every package version the generated projects use is in `src/versions.ts`, in one place, so a release always
generates a combination that was tested together.

## Testing

```sh
pnpm --filter @webgeeks-pl/create-starter test       # unit tests, seconds
```

Before a release, generate the main variants into a temporary folder and run `just check` and `just test-e2e`
in each. The unit tests catch broken templates; only a real build catches a broken combination of versions.
