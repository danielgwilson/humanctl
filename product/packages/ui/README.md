# UI components

Start with the [registry](AGENTS.md). It maps an interaction to a component, including buttons, menus, post rows, answer strips, card stacks and the media viewer. Import the closest component from `@humanctl/ui` in an app screen.

## From a component to a screen

1. `src/tokens` defines theme values. `src/motion` owns transitions. Use these shared values for light, dark, keyboard and reduced-motion behavior.
2. `src/primitives` and `src/ios` hold shared controls. `src/blocks` composes them into larger interactions. Put data loading and navigation in the consuming app.
3. Add a new component to `scripts/registry-items.ts`, the package exports and the catalog. Include synthetic fixtures. Add a keyboard test if the component takes input.

After installing the product dependencies, run `npm run catalog` from this directory. Stop it with Ctrl+C. Regenerate the registry with `npm run ui:registry -- --write`. Run `npm run ui:check` and `npm run ui:selftest`.

Set `HUMANCTL_CHROME` to a Chromium executable or run `npm run browser:install`. `npm test` builds the catalog and runs keyboard, layout and browser rendering checks. Generated captures in `.shots-new` stay local. The default run renders every state. Review the affected states at phone and laptop sizes.

[Third-party notices](THIRD_PARTY_NOTICES.md) describe upstream components. Keep the license with imported sources.
