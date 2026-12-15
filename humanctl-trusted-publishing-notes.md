# Publish humanctl to npm

Follow the [release checklist](docs/releasing.md). The publisher uses the GitHub Actions identity for `danielgwilson/humanctl` and `publish.yml`. Keep the npm trusted publisher settings aligned with that repository and workflow. No registry credential belongs in this checkout.

[CI](.github/workflows/ci.yml) tests the product, package and site. [The tag job](.github/workflows/publish.yml) checks that the version, main commit and reviewed package digest match before publishing the tarball with provenance. A tag starts a public release. Get approval for those exact bytes first.

The archive contains two entry points, the compiled CLI, server and browser app, a database schema, the previous file CLI, agent instructions, working examples, a README illustration and licenses. The Next.js documentation site, source maps, settings, test data and development dependencies stay out of it. Run `npm run publish:check` to inspect and install the actual tarball from disk. Installing its dependencies still needs the npm registry.
