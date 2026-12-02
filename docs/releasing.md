# Releasing

## The starter

1. Bump `version` in `starter/package.json`.
2. Generate and check the main variants (see [How it works](how-it-works.md#testing)).
3. Tag and push: `git tag starter-v0.2.0 && git push origin starter-v0.2.0`.

The release workflow checks that the tag matches the package version, tests, and publishes to npm with provenance.
It signs in with npm trusted publishing, so no npm token is stored anywhere.

### The very first publish

npm only lets you set up trusted publishing for a package that already exists, so version 0.1.0 goes out by hand:

```sh
npm login
cd starter && npm publish --access public
```

Then on npmjs.com, open the package's Settings → Trusted Publisher, choose GitHub Actions, and enter
`webgeeks-pl`, `fire-starter` and `release-starter.yml`. Every later version goes through the workflow.

## geek

1. Bump `geek.version` in `starter/src/versions.ts`, so new projects use the new release.
2. Tag and push: `git tag geek-v0.2.0 && git push origin geek-v0.2.0`.

The release workflow tests, builds every platform with GoReleaser and publishes the GitHub release with
`checksums.txt`, which the launchers verify. Never replace a published release: projects pinned to it would
download different bytes than they were tested with. Existing projects move to a new version when someone changes
`version` in their `geek.json`.
