# Verify a release

Use a fresh clone, the Node version in `.nvmrc` and the npm version in `packageManager`. Keep the working tree, Git history and handoff clean.

1. Inspect the diff from the public base and all new commits, filenames, author metadata and binary assets. Review examples and decoded images, including thumbnails and site assets. Use synthetic fixtures for screenshots. Run the repository scans and `git diff --check`.
2. Match the package and `product/packages/api/src/version.ts` versions. Update public instructions and the changelog. Regenerate OpenAPI with `npm --prefix product run openapi -w @humanctl/api`. Check both lockfiles. Run `npm audit` here and in `product`.
3. Follow the [package checks](../CONTRIBUTING.md#test-the-package). Run the product tests and phone check. Inspect the unpacked archive and the production site, including network requests. Test a fresh install, a cold restart and a copy from the previous release.
4. Give a fresh tester only the package and public instructions. Record setup, first useful result and every point of confusion. Repeat after fixing problems. Label browser simulation and any untested device steps.
5. Rebuild the identical tarball in a fresh checkout. Put its SHA-256 line with two spaces before the basename in `release/VERSION.sha256`, then run `npm run publish:check -- --verify`. Never regenerate a checksum to silence an unexplained difference.
6. Get approval for the exact public commit, website and tarball. Only an authorized maintainer releases. The tag workflow requires `vVERSION` on current main, runs CI and compares a fresh build against the reviewed digest before publishing that archive with provenance. Confirm that the registry tarball matches, install it from scratch and verify the deployed site and links. If any part fails, stop distribution and record the partial state.

The npm tarball pins direct runtime versions. Transitive and platform dependencies are installed by npm. Record the resolved dependency tree for the actual test host separately. Keep evidence, signing material and test outputs outside the public checkout.
