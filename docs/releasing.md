# Verify a release

Only an authorized maintainer pushes a version tag. That action publishes to npm. The GitHub release stays in draft until a maintainer approves the download.

## Prepare a candidate

Use a fresh checkout of the public repository with the Node version in `.nvmrc` and the npm version in `packageManager`. Run `npm ci` and `npm run app:install`. Start a release branch from current `origin/main`. Bring in the reviewed changes. Write user-facing notes in `release/VERSION.md` and name the new version in the [changelog](../src/app/(site)/changelog/page.tsx). Check the [installation template](../release/START-HERE.md). Commit the reviewed changes and notes locally.

Replace `VERSION` below with the next stable version, without a leading v.

```sh
git fetch origin main
node scripts/prepare-release.mjs prepare VERSION
git diff --check
git diff
```

The helper checks for a clean release branch, current main and an unused tag. It uses [npm version](https://docs.npmjs.com/cli/v11/commands/npm-version/) without creating a commit or tag. It updates the package, root lockfile, CLI version and install examples, then regenerates OpenAPI with `npm --prefix product run openapi -w @humanctl/api`. Review the changes to all six files and commit them locally.

## Review the package

1. Inspect the diff from the public base, new commits, filenames, author metadata and binary assets. Review decoded images, including thumbnails and site assets. Use synthetic fixtures for screenshots. Run the repository scans, check both lockfiles and run `npm audit` here and in `product`.
2. Run the [package checks](../CONTRIBUTING.md#test-the-package), including the product tests and phone check. Inspect the unpacked archive and production site, including network requests. Test a fresh install, a cold restart and a copy of data from the previous release.
3. Give a fresh tester only the package and public instructions. Record setup, first useful result and any confusion. Repeat after fixing problems. Distinguish browser simulation from physical device checks.
4. Keep the approved archive and its SHA-256 outside the checkout. The tarball pins direct runtime versions. Record the dependencies that npm actually installed on each test host. Keep evidence, signing material and test outputs out of Git.

## Record the reviewed bytes

Use a second clean checkout of the same release branch with both dependency sets installed. Replace `SHA256` with the 64 lowercase hex characters from the reviewed archive.

```sh
node scripts/prepare-release.mjs record VERSION SHA256
npm run publish:check -- --verify
python3 scripts/release-kit.py
```

The record step rebuilds and rehearses the npm publish offline. It writes `release/VERSION.sha256` only on a match and refuses to overwrite an existing digest. Investigate any difference before continuing. Inspect `output/humanctl-VERSION.zip`, its three files and `output/release-notes.md`.

Commit the checksum, push the release branch and run `gh pr create --base main`. Include the exact digest and evidence from the package checks. Get independent review and green CI for the final head before merging.

## Publish and confirm delivery

Verify the live site and links. Compare the merged tree with the reviewed tree and confirm that main still points to the approved release commit. With release approval, push just the `vVERSION` tag on that commit. Watch [Publish](../.github/workflows/publish.yml).

- `publish` runs after CI, checks the tag, current main and reviewed checksum, then publishes the exact archive with provenance.
- `verify-published` waits for npm's latest version and provenance. It verifies the downloaded bytes and signed source, installs a fresh copy, starts the server and checks the Feed in a browser.
- `draft-release` rebuilds the ZIP from the registry and attaches it to a GitHub draft. Inspect the draft notes and compare the downloaded attachment against the reviewed ZIP. Publish the draft only after they match. Download the public asset again and check the package and release links.

If verification fails after npm publication, record the partial release and stop further distribution. Check the registry before attempting any recovery. Never republish the same version or move a released tag. For a transient verification failure, use `gh run rerun RUN_ID --failed` after confirming that `publish` succeeded. You can also run `node scripts/verify-published.mjs` on the exact tagged checkout while it is the latest version. If a draft already exists, inspect it before retrying its creation.
