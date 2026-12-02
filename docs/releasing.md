# Releasing

## The starter

1. Bump `version` in `starter/package.json`.
2. Generate and check the main variants (see [How it works](how-it-works.md#testing)).
3. `pnpm --filter @webgeeks/create-starter build && pnpm --filter @webgeeks/create-starter publish --access public`

## geek

1. Bump `geek.version` in `starter/src/versions.ts`, so new projects use the new release.
2. Tag and push: `git tag geek-v0.2.0 && git push origin geek-v0.2.0`.

The release workflow tests, builds every platform with GoReleaser and publishes the GitHub release with
`checksums.txt`, which the launchers verify. Never replace a published release: projects pinned to it would
download different bytes than they were tested with. Existing projects move to a new version when someone changes
`version` in their `geek.json`.
