# Releasing

## The starter

1. Bump `version` in `starter/package.json`.
2. Generate and check the main variants (see [How it works](how-it-works.md#testing)).
3. Commit and push the bump, then tag and push: `git tag starter-v0.2.0 && git push origin starter-v0.2.0`.
4. Approve it: when the workflow finishes, the version waits on npmjs.com under the package's staged versions.
   Approve it with `npm stage list` and `npm stage approve <id>` (the id is also at the end of the workflow's log),
   confirming with your passkey. `npm stage` needs npm 11.21 or newer; with an older one, run it as
   `npx -y npm@11.21.3 stage …`.

The release workflow checks that the tag matches the package version, tests, and stages the release on npm with
provenance. It signs in with npm trusted publishing, so no npm token is stored anywhere. It can only stage: nothing
reaches users until a maintainer approves it with 2FA, so a leaked GitHub token or a bad workflow change can't
publish a version on its own.

### The very first publish

npm only lets you set up trusted publishing for a package that already exists, so version 0.1.0 goes out by hand:

```sh
npm login
cd starter && npm publish --access public
```

Then on npmjs.com, open the package's Settings → Trusted Publisher, choose GitHub Actions, and enter
`webgeeks-pl`, `fire-starter` and `release-starter.yml`, with no environment. Keep the permission at
**npm stage publish**, the default. Every later version goes through the workflow.

## geek

1. Bump `geek.version` in `starter/src/versions.ts`, so new projects use the new release.
2. Tag and push: `git tag geek-v0.2.0 && git push origin geek-v0.2.0`.

The release workflow tests, builds every platform with GoReleaser and publishes the GitHub release with
`checksums.txt`, which the launchers verify. Never replace a published release: projects pinned to it would
download different bytes than they were tested with. Existing projects move to a new version when someone changes
`version` in their `geek.json`.
