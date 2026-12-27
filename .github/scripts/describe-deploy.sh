#!/usr/bin/env bash
# Turns the deploy job's outputs into one plain sentence about what players see
# now, and reports it. Run by deploy.yml's `report` job.
#
# Needs: DEPLOYED, LIVE, DETAIL, ROLLBACK, AFTER, GITHUB_SHA, plus what
# report-deploy-problem.sh needs.
set -euo pipefail

commit=${GITHUB_SHA::7}
if [ "$DEPLOYED" != "success" ]; then
  title="Deploy of $commit did not go out"
  body="It stopped before or during the deploy. The site is probably still on the version it had, but nothing checked it."
elif [ "$LIVE" = "database" ]; then
  title="Callout can't reach its database"
  body="$commit is live and its pages load, but Supabase did not answer. It was not rolled back, because the old version would fail the same way. Check that the Supabase project is not paused."
elif [ "$LIVE" != "broken" ]; then
  title="Deploy of $commit was not checked"
  body="$commit is live, but the live check itself crashed, so nobody knows if it works. Open the site and look. It was not rolled back."
elif [ "$ROLLBACK" != "success" ]; then
  title="Callout is broken and could not be rolled back"
  body="$commit failed the live check and the rollback failed too, so players still get the broken version."
elif [ "$AFTER" = "ok" ]; then
  title="Deploy of $commit was rolled back"
  body="The new version failed the live check. The previous version is back and passes the same check. $commit is still on master, so the next deploy ships it again: fix or revert it before closing this."
else
  title="Callout may still be broken after a rollback"
  body="$commit failed the live check and the previous version was put back, but that does not pass the check either."
fi
[ -z "$DETAIL" ] || body="$body

What the check saw: $DETAIL"

bash "$(dirname "$0")/report-deploy-problem.sh" "$title" "$body"
