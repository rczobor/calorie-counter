# Plugin publication kit

Everything needed to list the app in the ChatGPT and Claude directories, except
what waits for the final name and domain. Nothing here deploys or submits
anything. "Calorie Counter" may still change.

## Contents

| For     | What                                                                                                                                                                                     |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Both    | [Package folder](../../plugins/calorie-counter/) with the shared icon and [setup skill](../../plugins/calorie-counter/skills/get-started/SKILL.md), and the [tool audit](tool-audit.md)  |
| ChatGPT | [`plugin.json`](../../plugins/calorie-counter/plugin.json) (listing and review cases) and [`mcp.json`](../../plugins/calorie-counter/mcp.json)                                           |
| Claude  | [Connector listing](claude-listing.md), [`.claude-plugin/plugin.json`](../../plugins/calorie-counter/.claude-plugin/plugin.json), [`.mcp.json`](../../plugins/calorie-counter/.mcp.json) |
| Review  | [Reviewer guide](reviewer-guide.md), [synthetic data](reviewer-fixtures.json), [result tracker](review-results.json)                                                                     |
| Launch  | [Production move](production-transition.md)                                                                                                                                              |

The public pages are `/privacy`, `/terms` and `/support` in the app. They are
prerendered, so they read without JavaScript
([ADR 0002](../adr/0002-prerender-public-documents.md)).

## Installing before the listings

- **Claude:** **Add to Claude** in Settings → AI assistants opens Claude's
  [prefilled connector dialog](https://claude.com/docs/connectors/building/directory-vs-custom).
  This is the easiest way to connect.
- **Claude plugin:** [`.claude-plugin/marketplace.json`](../../.claude-plugin/marketplace.json)
  makes this repository a plugin marketplace once it is on `main`. In Claude
  Code, run `/plugin install calorie-counter --marketplace rczobor/calorie-counter`.
  On claude.ai, open Customize → Plugins, choose Add marketplace, and enter
  `rczobor/calorie-counter`. It uses the same server URL as the connector, so
  people who have both see one set of tools.
- **ChatGPT:** OpenAI documents no link that prefills a server, so the app links
  to [ChatGPT Plugins](https://chatgpt.com/plugins) and lists the steps. Plans
  and workspace settings limit custom servers; a directory listing avoids that.

The Claude files use the live addresses. The ChatGPT package keeps `.invalid`
addresses on purpose: OpenAI does not let a published plugin's server domain
change.

## Local checks

```bash
pnpm run plugin:check
claude plugin validate plugins/calorie-counter --strict --profile directory
claude plugin validate . --strict
```

`plugin:check` covers ChatGPT's listing limits, tool names and scopes, the eight
review cases, the tool audit, test data totals, and that the two packages agree.
It also runs in `pnpm run test`. No local check replaces the directories' own
scans or proves how a model behaves.

To build the ChatGPT ZIP, include only its own files:

```bash
cd plugins/calorie-counter
zip -r /tmp/calorie-counter-plugin.zip plugin.json mcp.json skills assets
```

Never put credentials, reviewer logins or evidence in the ZIP or repository.

## Still to do

Waiting for the name and domain:

- [ ] Choose the name and check its domain and trademarks. OpenAI warns against
      overly generic names.
- [ ] Set up production Clerk and move accounts
      ([steps](production-transition.md)).
- [ ] Put the MCP server on the final domain, then replace the `.invalid`
      addresses and the Claude files' live addresses.
- [ ] Set `OPENAI_APPS_CHALLENGE` in Convex to the portal's token. The server
      then returns it at `/.well-known/openai-apps-challenge`.
- [ ] If the name changes, update the package names, listing text, app text,
      icon and the connector name in the **Add to Claude** link.

Operator decisions:

- [ ] Ask OpenAI whether calorie and weight logs are allowed. It bans protected
      health information and limits other sensitive data, and our privacy notice
      calls these records health data. Do this before recording the demo.
- [ ] Review the terms. They set no minimum age, governing law or launch
      countries.
- [ ] Make sure the publisher name, Robi Czobor, matches the identity verified
      with OpenAI. Submit from a project without EU data residency.
- [ ] Confirm the MIT license. It covers only the files in the package folder.

Before submitting:

- [ ] Create the demo account, accept the privacy notice in the app, and load
      the synthetic data. Its sign-in must not need MFA or an emailed code,
      including on a new device.
- [ ] Run P1–P5 and N1–N3 on ChatGPT on the web and on mobile, and record the
      demo. In Claude, run every tool as a custom connector.
- [ ] Submit to ChatGPT. In Claude's
      [directory portal](https://claude.ai/directory/manage), submit the
      connector first, then the plugin, from the same account so the two
      listings can be paired.

## Requirements

Checked on 2026-11-30. Check them again before submitting.

- OpenAI: [submission](https://developers.openai.com/plugins/deploy/submission),
  [review](https://developers.openai.com/plugins/deploy/app-review),
  [errors and limits](https://developers.openai.com/plugins/deploy/submission-errors),
  [guidelines](https://developers.openai.com/plugins/plugin-guidelines),
  [packaging](https://developers.openai.com/plugins/build/plugins)
- Claude: [connectors](https://claude.com/docs/connectors/building/submission),
  [publishing](https://claude.com/docs/directory/publish),
  [plugins](https://claude.com/docs/plugins/submit),
  [plugin checklist](https://claude.com/docs/plugins/pre-submission-checklist),
  [policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy)
