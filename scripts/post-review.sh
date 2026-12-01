#!/usr/bin/env bash
# Posts Claude's review of a pull request: one inline comment per problem, and one summary
# comment that each later review replaces. Claude only fills in fields. The layout is all
# here, and several repositories use this same file, so change the layout in all of them.
# Takes the review as a JSON file in the shape claude-review.yml asks for. Needs the gh CLI
# with GH_TOKEN, GH_REPO, PR_NUMBER and HEAD_SHA set; the Claude review workflow runs it.
set -euo pipefail

review=$1

problems=$(jq -c --arg commit "${HEAD_SHA:0:7}" '
  def section($title):
    if . == "" then "" else "\n\n<details><summary>\($title)</summary>\n\n\(.)\n\n</details>" end;
  {
    P0: {colour: "red", label: "Critical"},
    P1: {colour: "orange", label: "High"},
    P2: {colour: "yellow", label: "Medium"},
    P3: {colour: "lightgrey", label: "Low"}
  } as $priorities
  | .problems[]
  | $priorities[.priority] as $priority
  | .title |= gsub("\\s+"; " ")
  | .badge = "<sub><sub>![\(.priority)](https://img.shields.io/badge/\(.priority)-\($priority.colour)?style=flat)</sub></sub>"
  | .comment =
      "\(.badge) **\($priority.label)** · **\(.category)**\n\n**\(.title)**\n\n\(.body)"
      + (.evidence | section("🔍 Evidence"))
      + (.fix | section("🛠️ How to fix"))
      + (if .suggestion == "" then "" else "\n\n````suggestion\n\(.suggestion | rtrimstr("\n"))\n````" end)
      + "\n\n<sub>Claude review · `\($commit)`</sub>"
' "$review")

# GitHub refuses a comment on a line outside the diff, for example. Those get no URL, and
# the summary carries them in full. The next review reads it, so no problem is lost.
posted=''
while IFS= read -r problem; do
  if [ -z "$problem" ]; then continue; fi
  comment=$(jq -c --arg commit "$HEAD_SHA" \
    '{commit_id: $commit, side: "RIGHT", path, line, body: .comment}' <<< "$problem")
  if ! url=$(gh api "repos/$GH_REPO/pulls/$PR_NUMBER/comments" --input - --jq .html_url <<< "$comment"); then
    url=''
  fi
  posted+=$(jq -c --arg url "$url" '.url = $url' <<< "$problem")$'\n'
done <<< "$problems"

jq -r \
  --arg commit "${HEAD_SHA:0:7}" \
  --arg run "$GITHUB_SERVER_URL/$GH_REPO/actions/runs/$GITHUB_RUN_ID" \
  --slurpfile problems <(printf '%s' "$posted") '
  def count($word): "\(.) \($word)\(if . == 1 then "" else "s" end)";
  ($problems | length) as $new
  | (.still_open | length) as $open
  | "### Claude review · " + (
      if $new > 0 then "⚠️ \($new | count("new problem"))"
      elif $open > 0 then "⚠️ No new problems, \($open) still open"
      else "✅ No problems found" end),
    "",
    .summary,
    (if $new > 0 then
      "",
      "| Priority | Type | Problem | Where |",
      "| :-: | --- | --- | --- |",
      ($problems | sort_by(.priority)[]
        | "`\(.path):\(.line)`" as $where
        | "| \(.badge) | \(.category) | \(.title | gsub("\\|"; "\\|")) | \(if .url == "" then $where else "[\($where)](\(.url))" end) |")
    else empty end),
    ($problems | map(select(.url == "")) | if length > 0 then
      "",
      "#### Problems without an inline comment",
      (.[] | "", "`\(.path):\(.line)`", "", .comment)
    else empty end),
    (if $open > 0 then
      "",
      "#### Still open from earlier reviews",
      "",
      (.still_open[] | "- \(.)")
    else empty end),
    (if (.checked | length) > 0 then
      "",
      "<details><summary>🔎 What I checked (\(.checked | length))</summary>",
      "",
      (.checked[] | "- \(.)"),
      "",
      "</details>"
    else empty end),
    "",
    "<sub>Reviewed `\($commit)` · [Run log](\($run)) · Advisory, never blocks a merge</sub>"
' "$review" | gh pr comment "$PR_NUMBER" --edit-last --create-if-none --body-file -
