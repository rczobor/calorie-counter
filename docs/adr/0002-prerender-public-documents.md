# ADR 0002: Prerender the public documents

- Status: Accepted
- Date: 2026-11-30

## Context

ADR 0001 keeps every route client-only and asks for a new ADR before a public
route renders on the server. The privacy notice, terms and support pages are
public, and the ChatGPT and Claude directories link to them. As client-only
routes their HTML held no text, so a reader or automated check without
JavaScript saw an empty page.

## Decision

`/privacy`, `/support` and `/terms` render during the build's existing
prerender step. They use no loaders, server functions, identity or Convex data,
so there is no server authentication boundary to define. Every other route
stays `ssr: false`.

## Consequences

- The prerendered text is English; the browser switches language after
  hydration, like the rest of the shell.
- These pages must render the same on the server and while hydrating. Dates
  stay ISO until hydration, because their format follows the browser's region.
- A document must not read account data. One that needs it belongs behind the
  auth gate.
