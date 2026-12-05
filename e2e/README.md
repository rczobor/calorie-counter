# Browser smoke tests

`pnpm run test:e2e` builds the app in the committed `e2e` mode, serves the
build and runs the real dashboard route in Chromium. That mode sets `VITE_E2E_MOCKS=true`, bypasses the
external Clerk gate, and aliases only Convex's React transport to
`src/testing/e2e/convex-react-adapter.tsx`.

The adapter is deliberately narrow: it serves seeded data through the same
bounded domain queries as production (`people:list`, `catalog:listIngredients`,
`cooking:listSessions`, `cooking:listCookedFoodsForSession`,
`meals:listForDay`, `meals:getDaySummary`, and `meals:getDetail`). It also serves
the date-aware `people:listForDay` and `meals:getDayNutrition` reads, history,
reusable-food archive/restore, account logging defaults, focused cooking edits,
meal correction, and recording, correcting and deleting weights. It serves two synthetic households and people, household membership
settings, and the bootstrap mutation. It supports `nutrition:createMeal` for
the browser flow. Household tests verify device selections and draft isolation
across switching and refresh; backend tests cover actual membership and data
isolation. Unsupported queries return no data
and unsupported mutations fail with an explicit error. The browser still
exercises the real router, dashboard, form controls, table, toast, and
client-side calculations; it is not a separate test page.

The mock flag defaults to off, `.env.e2e` contains no secrets, and Vite refuses
to build with the flag on Vercel, so no deployment carries the adapter. Run live Clerk/Convex
integration checks separately against a disposable deployment.

## Run and review

Use the Node version declared in `package.json`, then run
`pnpm run setup:worktree`. The frozen install preserves the lockfile and needs
no environment file. Install Chromium once when missing with
`pnpm exec playwright install chromium`.

`pnpm run test:e2e` runs tests in parallel against a fresh build; the dev
server's on-demand compilation timed out under parallel workers, and a built app
also tests the code splitting that ships. A test that intercepts a lazily loaded
module matches its built chunk (`/assets/calendar-<hash>.js`). Playwright starts
and stops its own server and refuses to reuse an occupied port. Run a focused
flow with `pnpm run test:e2e -- e2e/layout.spec.ts`.

For visual iteration, `pnpm run dev:e2e` serves these same real components and
synthetic households at `http://127.0.0.1:4173/`. Stop that manual server before
running the browser suite. Review light/dark mode, desktop/mobile layouts, and
the affected empty, loading, and error states. Share evidence through the
reviewer's supported surface; a host-local path alone is insufficient on a
remote device. No separate design-only implementation is needed.

For design reviews, `VITE_E2E_SCENARIO=design pnpm run dev:e2e` replaces the
minimal seed with fuller synthetic data from
`src/features/demo/sample-data.ts`: several assistant-logged meals a day with
mixed sources and provenance, two weeks of history with over-goal days and a
gap, and an archived duplicate. The browser suite always uses the minimal seed.
