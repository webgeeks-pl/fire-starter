---
name: update-dependencies
description: Update NuGet and npm packages safely, one group at a time, with checks between steps. Use when asked to update dependencies, fix a vulnerable package, or act on the "Vulnerable dependencies" issue.
---

# Update dependencies

## See what's there

- `just audit`: packages with known vulnerabilities. Fix these first.
- `just outdated`: everything with a newer version.

## Update in small groups

Update one group, run the checks, then move on. A group is packages that release together:
all `@angular/*`, all `Microsoft.AspNetCore.*` and `Microsoft.EntityFrameworkCore.*`, all `@typescript-eslint/*`, etc.

- npm: `pnpm --filter <app> update <package>@<version>`. For Angular majors use `just ng update @angular/core @angular/cli`,
  which also migrates code.
- NuGet: change the version in the `.csproj` (or `dotnet add <project> package <name> --version <v>`).
- A vulnerable package you don't reference directly: update the package that brings it in; only if that's
  impossible, add a direct reference to the fixed version and say so in the commit body.

After each group: `just check`. Read the release notes of every **major** update and tell the user about breaking changes.

## Commit

One commit per group: `build(deps): update angular to 22.4`. Keep lockfile changes in the same commit.

## Don't

- Don't update everything at once: when something breaks, you won't know what.
- Don't change `global.json` or the Node version without asking; that affects everyone's machine and CI.
