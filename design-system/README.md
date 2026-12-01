# Design system

The source of the app's Claude design system: a private "Design System"
artifact in Claude that holds the app's colours, type, components and usage
rules, so designs, decks and pages Claude makes match the app.

The app's code stays the source of truth. This folder holds only what the code
cannot say, and `scripts/design-system.ts` builds the rest.

## What is where

- `project/`: files published as written. `README.md` is the brand guide,
  `components/<Name>/README.md` a component's usage rules and
  `components/<Name>/preview.html` its live preview. `components/Cover` is the
  artifact's cover and `components/index.d.ts` the props it documents.
- `usage.json`: one usage note per token in `src/styles.css`, type styles under
  `type:<name>`. The build fails when a token has none.
- `components.json`: the modules compiled into the bundle and the icons the
  previews use. `card: false` exports a module without a component card.

Built from the code on every run: `tokens.json` (the `:root`, `.dark` and
`@theme` blocks of `src/styles.css`), the component bundle and its stylesheet,
React, and the Inter font files.

## Commands

- `pnpm run design-system`: build into `node_modules/.cache/design-system`.
- `pnpm run design-system:preview`: build, then serve every preview in light
  and dark at http://127.0.0.1:4174/check/index.html.

## Updating the artifact

Publishing needs Claude's Artifact tool, so ask Claude to re-sync the Calorie
Counter design system from code. It should build, check the previews, then
publish `node_modules/.cache/design-system/project` to the artifact with the
file map in `publish-files.json`, changed files only. The artifact's
`project/design-system.json` index and its uploaded logos live in the artifact:
read the index there and keep its keys.

## Adding a component

1. Add its module to `components.json`.
2. Write `project/components/<Name>/README.md` (first sentence is the summary)
   and `preview.html`. Line 1 of a preview is its
   `<!-- @dsCard group="…" height=N -->` marker; the body mounts
   `window.CalorieCounter.<Name>` on a `ds-stage`.
3. Add its props to `project/components/index.d.ts`.
4. Run the preview command and check both themes.

## How the bundle differs from the app

- Dark follows `data-theme="dark"` on the root element, as the artifact's page
  sets it; the app's `.dark` class is rewritten at build time.
- The stylesheet omits the token blocks and the font import, which
  `tokens.json` provides, so a value edited on the artifact's page takes
  effect.
- It is compiled without the React Compiler and reads React from the page's
  globals.
