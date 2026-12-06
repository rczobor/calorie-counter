# Calorie Counter

A household nutrition tracker: TanStack Start and React 19 on the client,
Convex for data and domain rules, Clerk for sign-in. Lint, type checks and tests
enforce most repository rules; their messages say how to comply. CI
(`.github/workflows/ci.yml`) is the merge gate.

## Judgment the checks cannot make

- **History is evidence.** A past meal keeps meaning what it meant. Archive
  referenced records with an optional `archived: true` marker (see saved foods)
  instead of deleting them; recipe versions and goal history keep edits from
  rewriting the past.
- **An ID from the client is not authorization.** After
  `requireAuthenticatedHousehold`, check that every document you load or
  follow belongs to that household (`assertOwnedOrThrow`).
- **Derived data moves with its source.** A write that changes what someone
  ate must keep `dailySummaries` right. Reuse the helpers in `convex/nutrition.ts`
  and `convex/lib/` rather than recomputing in a component.
- **The backend ships first.** Merging to `main` pushes Convex, then publishes
  the frontend; if publishing fails the new backend stays live, and Vercel's
  rollback restores only the frontend (see "Deploying and rolling back" in
  `README.md`). Keep backend changes working with the frontend in production.
  Existing documents may have the old shape: add fields as optional, and split
  a tightening change into expand, migrate
  (`pnpm exec convex run --prod <module:function> '{}'` after the expand
  deploy) and contract pull requests.

## Interface text

English and Hungarian. Text lives in a sibling `*.messages.ts`
(`defineMessages`); `src/i18n/glossary.ts` names each concept. Hungarian
addresses the person informally (te), uses nouns for buttons ("Mentés"), keeps
a noun after a number singular ("3 étel"), and never attaches suffixes to an
interpolated name or value ("Napi cél · Anna").

## Working here

- Review UI with the real components and synthetic data in `pnpm run dev:e2e`,
  at phone and desktop widths, light and dark. Mocked checks do not prove live
  Clerk or Convex.
- Preview deployments use a Convex preview from a daily quota: deploy one only
  when asked, by pushing the branch and calling the Vercel connector's
  `create_deployment` with `slug: "nethzyrs-projects"` and `requestBody:
{ name: "calorie-counter", project: "calorie-counter", gitSource: { type:
"github", org: "rczobor", repo: "calorie-counter", ref: "<branch>" } }`.
- Taking over a Renovate branch: add a separate fix commit on its latest head;
  never amend the bot's commit. Keep major upgrades in their own pull request.
