# Production move

Steps for the final name, domain and production Clerk. **None have been done.**
Each one that touches a live service needs Robi's go-ahead and an exact target.
Keep account IDs, tokens and backups out of this repository.

## 1. Choose the addresses

1. Choose the name and buy the domain.
2. Choose the MCP server's permanent address. OpenAI does not let its domain
   change after publishing. There are two options:
   - **Route it through Vercel on the app's domain** (try first). Forward `/mcp`,
     `/mcp/*` and the server's `/.well-known/*` paths to Convex, and set the MCP
     component's `siteUrl` option to the app's domain. This is untested. Check
     sign-in, tool calls and streaming before relying on it.
   - **Use a Convex custom domain.** It needs Convex Pro. Set it as Convex's
     `CONVEX_SITE_URL`, then check that the home screen widget still works.
3. Check that the server's sign-in details, the resource URL in its 401 reply
   and `/.well-known/openai-apps-challenge` all use that address.

## 2. Move sign-in to production Clerk

Clerk's production setup needs a domain you own. Create the production instance,
its `convex` JWT template (audience `convex`) and its social sign-in credentials.
Development users and settings do not carry over. Keep the Convex data where it
is.

Convex identifies an account by `users.tokenIdentifier`, which includes Clerk's
issuer. Everything the account owns points to its `users` row, so moving an
account changes that one field. `CLERK_JWT_ISSUER_DOMAIN` accepts one issuer, so
old and new sign-ins cannot both work without a code change.

Before the move, write and test a one-off `internalMutation` that:

- takes a private old-to-new ID list, confirmed by each person signing in to
  production Clerk. Never match accounts by email or trust an ID sent by a client;
- updates the existing `users` row and changes nothing if run again;
- stops if the new ID already has a row. Signing in to the app first creates a
  new account and household, so resolve that by hand and never merge them
  automatically;
- logs each change so it can be undone.

In tests, check that memberships, roles, preferences, privacy consent, linked
people, widgets, meals, goals and totals stay the same. Follow the
expand-migrate-contract steps in [AGENTS.md](../../AGENTS.md), and remove the
mutation after the move.

Assistant connections store the Clerk ID, not the `users` row, so they cannot
move. Disconnect them and have everyone reconnect once. Retry keys belong to a
connection, so first resolve any save that may not have finished, and never
retry it with a new key. Drafts are saved per account in the browser; people
should save or export theirs first.

## 3. Switch over

1. Rehearse with synthetic accounts in an
   [isolated environment](../chatgpt-mcp-test-environment.md).
2. Make a private backup and make sure you can roll back.
3. Pause changes from the app and assistants, and record row counts and totals.
   Hiding buttons in the app does not stop assistants.
4. Deploy the mutation. Switch the Clerk publishable key,
   `CLERK_JWT_ISSUER_DOMAIN`, `MCP_CONSENT_URL` and the MCP address together, run
   the mutation, and rebuild the app.
5. Sign in to each moved account and check its households, roles, people, old
   meals, goals and totals. With a new account, check setup. Confirm that an
   unrelated account has no access.
6. Reconnect ChatGPT and Claude. Check allowing, denying, read-only access,
   refresh, disconnecting and one approved synthetic save.
7. Allow changes again only once everything matches.

Then finish the [publication checklist](README.md#still-to-do).

## Roll back

Before anyone makes changes, restore the old settings and code, and undo only
the logged ID changes. Revoked connections cannot be restored, so people must
reconnect. Check the old accounts before allowing changes.

Once people have made changes, restoring the backup would lose them. Pause
changes, make another private backup and compare the two first. Never roll back
by deleting households or matching accounts by email. For an approved restore,
follow the [restore steps](../../README.md#production-schema-reset-and-restore).

## References

- [Clerk production setup](https://clerk.com/docs/guides/development/deployment/production)
- [Convex custom domains](https://docs.convex.dev/production/custom-domains)
- [OpenAI domain rules](https://developers.openai.com/plugins/deploy/app-review)
