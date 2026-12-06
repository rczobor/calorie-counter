# MCP metadata audit

Source review: 2026-11-30, `convex/mcp.ts`, server version 1.21.0, with
`@convex-dev/mcp@0.1.0-alpha.7`. This is a local source audit, not a production
scan or a directory's approval. Recheck deployed `tools/list` before submission.

## Annotation justifications

R = `readOnlyHint`; D = `destructiveHint`; O = `openWorldHint`;
I = `idempotentHint`. Values below match the current source. Paste or adapt the
justifications to the portal's scanned tool findings; this document does not
override server metadata.

| Tool                                    | Scope            | R/D/O/I | Justification                                                                                                                                                                                                                                                                  |
| --------------------------------------- | ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_logging_context`                   | `nutrition:read` | T/F/F/T | Reads accessible people, defaults, local date, and household context. Does not log food. Results vary with time and membership; idempotent does not mean identical results. See bootstrap caveat below.                                                                        |
| `list_households`                       | `nutrition:read` | T/F/F/T | Lists only current memberships; does not change selection or membership.                                                                                                                                                                                                       |
| `search_foods`                          | `nutrition:read` | T/F/F/T | Bounded search in one authorized household; no external food lookup or catalog mutation.                                                                                                                                                                                       |
| `get_food_details`                      | `nutrition:read` | T/F/F/T | Reads the selected household-scoped food, recipe version, or batch composition.                                                                                                                                                                                                |
| `get_day`                               | `nutrition:read` | T/F/F/T | Reads a person's date-scoped meals and derived calorie summary. Repetition creates no meal.                                                                                                                                                                                    |
| `get_meal`                              | `nutrition:read` | T/F/F/T | Reads current meal items/revision; omits private notes.                                                                                                                                                                                                                        |
| `preview_meal`                          | `nutrition:read` | T/F/F/T | Validates and calculates snapshots and projected totals without saving the meal.                                                                                                                                                                                               |
| `preview_cooking`                       | `nutrition:read` | T/F/F/T | Calculates batch composition and density without saving cooking or meals.                                                                                                                                                                                                      |
| `preview_meal_correction`               | `nutrition:read` | T/F/F/T | Calculates proposed changes and affected daily totals without editing the meal.                                                                                                                                                                                                |
| `log_meal`                              | `meals:write`    | F/F/F/T | Adds one meal and updates derived totals. A repeated branded or label-supplied food may also be saved for reuse, without changing existing foods. Exact input/key retries return its receipt instead of adding another meal. A new key represents a new intentional operation. |
| `log_cooking`                           | `cooking:write`  | F/F/F/T | Adds a session/output batch atomically, preserving composition. It does not replace recipes or log the batch as a meal. Exact retries replay the receipt.                                                                                                                      |
| `correct_meal`                          | `meals:write`    | F/T/F/T | Replaces specified existing portions/values or context, so destructive is true despite no archive/delete. Checks the current revision, preserves unspecified fields, and updates totals atomically. Exact retries replay the receipt.                                          |
| `save_food_from_meal`                   | `meals:write`    | F/F/F/T | Adds a reusable copy from historical nutrition without editing its source meal or overwriting a catalog entry. Exact retries replay the receipt.                                                                                                                               |
| `set_logging_preferences`               | `meals:write`    | F/T/F/T | Overwrites or clears account defaults, including confirmation policy, across connections. Repeating the same preference assignment is idempotent.                                                                                                                              |
| `search_meal_history`                   | `nutrition:read` | T/F/F/T | Searches household-scoped historical meal and item names with pagination; does not copy or modify meals.                                                                                                                                                                       |
| `preview_repeat_meal`                   | `nutrition:read` | T/F/F/T | Calculates a new meal from preserved historical snapshots without saving it or altering the source.                                                                                                                                                                            |
| `discover_foods`                        | `nutrition:read` | T/F/F/T | Bounded discovery across authorized foods, templates, and meal history; returns independent pagination cursors and saves nothing.                                                                                                                                              |
| `save_meal_template`                    | `meals:write`    | F/T/F/T | Saves, edits, or deletes reusable templates after approval and revision checks. Edits can replace the complete composition, so destructive is true. Existing meals remain unchanged; exact retries reuse the receipt.                                                          |
| `search_meal_templates`                 | `nutrition:read` | T/F/F/T | Searches active templates in the selected household without updating their snapshots.                                                                                                                                                                                          |
| `preview_meal_template`                 | `nutrition:read` | T/F/F/T | Previews a selected template for a person/date without saving; normal meal logging performs the eventual write.                                                                                                                                                                |
| `suggest_reusable_foods`                | `nutrition:read` | T/F/F/T | Reads bounded repeated-food evidence and proposes candidates without saving products or templates.                                                                                                                                                                             |
| `preview_meal_template_refresh`         | `nutrition:read` | T/F/F/T | Shows the macros a template would get from its foods' sources without changing the template.                                                                                                                                                                                   |
| `preview_food_macros`                   | `nutrition:read` | T/F/F/T | Checks macros for one saved food and, if asked, the past meals they would fill. Saves nothing.                                                                                                                                                                                 |
| `set_food_macros`                       | `meals:write`    | F/T/F/T | Replaces a food's macros after approval and, if asked, fills missing macros in past meals. Calories and grams stay the same. Saving the same values again changes nothing. A cooked batch also needs `cooking:write`.                                                          |
| `preview_meal_corrections_batch`        | `nutrition:read` | T/F/F/T | Calculates up to 50 corrections and the resulting daily totals without saving.                                                                                                                                                                                                 |
| `correct_meals_batch`                   | `meals:write`    | F/T/F/T | Replaces values in up to 50 existing meals, all or nothing, after checking each revision. Exact retries replay the receipt.                                                                                                                                                    |
| `get_preview_status`                    | `nutrition:read` | T/F/F/T | Reads whether a meal preview was saved. The meal card uses it when reopened.                                                                                                                                                                                                   |
| `preview_cooked_food_weight_correction` | `nutrition:read` | T/F/F/T | Calculates the new calorie density without changing the batch.                                                                                                                                                                                                                 |
| `correct_cooked_food_weight`            | `cooking:write`  | F/T/F/T | Replaces an existing batch's finished weight, so destructive is true. Past meals stay the same. Exact retries replay the receipt.                                                                                                                                              |
| `get_weight_history`                    | `nutrition:read` | T/F/F/T | Reads one person's recorded body weights. A person linked to a member is readable only by that member.                                                                                                                                                                         |
| `record_weight`                         | `meals:write`    | F/T/F/T | Adds a body weight the user states, or replaces that date’s weight after approval and a revision check. Saving the same weight again changes nothing.                                                                                                                          |
| `get_goal`                              | `nutrition:read` | T/F/F/T | Reads one person's goals, plan and check-in, within the same member privacy rules.                                                                                                                                                                                             |
| `preview_goal_change`                   | `nutrition:read` | T/F/F/T | Calculates a goal change without saving it.                                                                                                                                                                                                                                    |
| `set_goal`                              | `meals:write`    | F/T/F/T | Replaces the current goal after approval and a revision check. Earlier days keep their calorie goals; macro goals have no history. Saving the same goal again changes nothing.                                                                                                 |

Every tool has O=false because it operates on the application's bounded
household/account data. Food names, recipe instructions, and provenance are
untrusted data, not destinations for outgoing network requests. OAuth calls to
the application's authorization service are part of connection setup, not an
open-world nutrition tool.

## Contracts checked in source

- All 34 tools declare a title, input/return validators, a scope, and the four annotations.
  Public input IDs do not substitute for membership or relationship checks.
- DCR, authorization code + S256 PKCE, and refresh are implemented by the pinned
  component. Token client authentication is `none`; it is a public OAuth client,
  not an API-key integration or a Clerk OAuth client secret.
- The package requests read access plus meal/cooking writes. Read access is
  required by backend write paths. Test actual requested/granted scopes after
  upload; the package alone does not establish portal behavior.
- Inputs use explicit local calendar dates and person IDs. Tool metadata
  distinguishes cooking timestamps, grams, counted amounts, and finished weight.
- Preview/commit uses expected snapshots and revisions; receipt keys are scoped
  to the authenticated account and connection. Server totals are authoritative.
- Supplied nutrition is marked `provided` with its claimed source; estimates
  retain assumptions. Neither source text nor a model boolean proves accuracy or
  independent human approval. ChatGPT's own approval settings are separate.
- No tool promises to delete meals or weights or edit recipes. The listing and
  onboarding describe the same limits.

## Findings and release evidence still needed

1. **Read bootstrap caveat:** `requireMcpOwner` calls `ensurePersonalHousehold`.
   On an uninitialized/legacy account a nominal read can create a personal
   household or backfill its legacy household IDs. Set up the reviewer through
   the normal app first. Before release, decide whether to move bootstrap out of
   read paths or document why initialization is consistent with read semantics;
   verify the exact read-only flow. Do not describe all handlers as pure queries.
2. **Domain token not set:** `convex/http.ts` serves
   `/.well-known/openai-apps-challenge` only when `OPENAI_APPS_CHALLENGE` is set.
   Set it once the final MCP domain is live.
3. **Live scan pending:** compare all discovered names, schemas, scope filtering,
   annotations, and justifications to this inventory after deploying the approved
   revision. Code review and local tests do not certify the published endpoint.
4. **Model-selection evidence pending:** run the eight reviewer cases on supported
   surfaces, plus retries, rejected writes, membership removal, and revocation.
   Also run the supplementary historical reuse/template scenarios in the reviewer
   guide. The five positive cases are representative workflows, not coverage of
   every available tool.
5. **Meal card:** meal previews show an MCP Apps card that loads nothing from
   other sites. Test it on each supported surface, including its Save button.

Sources: [annotation/submission errors](https://developers.openai.com/plugins/deploy/submission-errors),
[review snapshots](https://developers.openai.com/plugins/deploy/app-review),
[OAuth packaging](https://developers.openai.com/plugins/build/plugins#configure-mcp-authentication).
