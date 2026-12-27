#!/usr/bin/env bash
# Opens one GitHub issue about a failed deploy and assigns it to the owner, so
# he gets an email. GitHub does not email anyone when a run started by
# github-actions[bot] fails. While the issue is open, automatic merges stop
# (merge-safe-updates.sh looks for the label).
#
# Needs: GH_TOKEN, REPO (owner/name), RUN_URL. Usage: report-deploy-problem.sh "<title>" "<body>"
set -euo pipefail

title=$1
body="$2

Run: $RUN_URL

Automatic updates are paused until this issue is closed."

gh label create deploy-failed --repo "$REPO" --color d73a4a --force \
  --description "A deploy failed; automatic updates wait until this is closed"

open=$(gh issue list --repo "$REPO" --state open --label deploy-failed --json number --jq '.[0].number // empty')
if [ -n "$open" ]; then
  # Same trouble again: add to it rather than stack up issues.
  gh issue comment "$open" --repo "$REPO" --body "**$title**

$body"
else
  gh issue create --repo "$REPO" --title "$title" --body "$body" --label deploy-failed --assignee "${REPO%%/*}"
fi
