#!/usr/bin/env bash
# Merges at most one waiting Dependabot update, then starts its deploy.
# Run by dependabot-automerge.yml when CI finishes on an update, and every
# morning for updates that were held overnight.
#
# Needs: GH_TOKEN, REPO (owner/name), and master checked out as the working
# folder (its package-lock.json is what an update is compared with).
# HOUR overrides the Pacific hour in tests.
set -euo pipefail

# Quiet hours hold the MERGE, not the deploy. Holding only the deploy would
# leave merged code waiting, and the next ordinary push would ship it at night.
# Without time zone data, `date` silently answers in UTC, which would put quiet
# hours in the middle of the day. Refuse instead.
zone=$(TZ=America/Los_Angeles date +%Z)
if [ -z "${HOUR:-}" ] && [ "$zone" != PST ] && [ "$zone" != PDT ]; then
  echo "::error::No Pacific time on this machine (got '$zone')."
  exit 1
fi
hour=${HOUR:-$(TZ=America/Los_Angeles date +%-H)}
if [ "$hour" -ge 17 ] || [ "$hour" -lt 2 ]; then
  echo "Quiet hours (5 PM to 2 AM Pacific, now hour $hour): updates wait for the morning run."
  exit 0
fi

# After a bad deploy the bad update is still on master, so another merge would
# only ship it again. Closing the issue is how a person says "carry on".
blocked=$(gh issue list --repo "$REPO" --state open --label deploy-failed --json number --jq '.[0].number // empty')
if [ -n "$blocked" ]; then
  echo "Issue $blocked about a failed deploy is open: not merging."
  exit 0
fi

prs=$(gh pr list --repo "$REPO" --state open --label automerge --limit 50 \
  --json number,author,headRefOid,headRefName,baseRefName \
  --jq 'sort_by(.number) | .[] | select(.author.login == "app/dependabot" and .baseRefName == "master") | [.number, .headRefOid, .headRefName] | @tsv')

update_lock=$(mktemp)

while IFS=$'\t' read -r pr sha branch; do
  [ -n "$pr" ] || continue
  # A re-run updates the same run, so each commit has one row per trigger. The
  # update's own runs only: the same commit can sit on another branch or fork.
  runs=$(BRANCH="$branch" gh api "repos/$REPO/actions/runs?head_sha=$sha&event=pull_request&per_page=100" \
    --jq '.workflow_runs[] | select(.name == "Deploy to Cloudflare Workers" and .head_repository.full_name == env.REPO and .head_branch == env.BRANCH) | [.status, .conclusion] | @tsv')
  # No run at all is not a pass.
  if [ -z "$runs" ] || grep -qvx $'completed\tsuccess' <<< "$runs"; then
    echo "PR $pr: checks are missing, unfinished or failed; leaving it."
    # Unfinished ones get another look when they end. One that ended any other
    # way than well (failed, canceled, held) never will, so a person has to.
    if grep -qP '^completed\t(?!success$)' <<< "$runs"; then
      gh pr edit "$pr" --repo "$REPO" --add-assignee "${REPO%%/*}" || true
    fi
    continue
  fi
  # A hijacked release would pass every check above, so nothing merges until
  # all of its packages have been public for a week, security updates included.
  # A person can still merge one by hand. The morning run tries again.
  age=0
  if gh api "repos/$REPO/contents/package-lock.json?ref=$sha" \
    -H 'Accept: application/vnd.github.raw' > "$update_lock"; then
    node "$(dirname "$0")/check-package-ages.mjs" package-lock.json "$update_lock" < /dev/null || age=$?
  else
    age=2
  fi
  if [ "$age" -eq 10 ]; then
    echo "PR $pr: waiting for its packages to be a week old."
    continue
  elif [ "$age" -ne 0 ]; then
    echo "::warning::PR $pr: could not tell how old its packages are; leaving it."
    gh pr edit "$pr" --repo "$REPO" --add-assignee "${REPO%%/*}" || true
    continue
  fi
  # --match-head-commit refuses if Dependabot pushed again after this CI run,
  # so only tested code merges.
  if ! gh pr merge "$pr" --repo "$REPO" --squash --delete-branch --match-head-commit "$sha"; then
    # The command also fails when the merge worked and only deleting the branch
    # did not, and a merged update must still be deployed.
    if [ "$(gh pr view "$pr" --repo "$REPO" --json state --jq .state)" != "MERGED" ]; then
      # A conflict, or a workflow file this token may not change. Assigning him
      # sends an email; one stuck PR must not block the others.
      echo "::warning::PR $pr could not be merged; leaving it."
      gh pr edit "$pr" --repo "$REPO" --add-assignee "${REPO%%/*}" || true
      continue
    fi
  fi
  # A merge made with GITHUB_TOKEN starts no other workflow, so the deploy has
  # to be started here (workflow_dispatch is the exception GitHub allows).
  for attempt in 1 2 3; do
    if gh workflow run deploy.yml --repo "$REPO" --ref master; then
      # One per run: each update then gets its own deploy, its own live check
      # and its own rollback.
      echo "Merged PR $pr and started its deploy."
      exit 0
    fi
    sleep $((attempt * ${RETRY_SECONDS:-5}))
  done
  echo "::error::PR $pr was merged but its deploy did not start."
  exit 1
done <<< "$prs"

echo "Nothing to merge."
