# 0008 — Updates are played before they merge and checked after they deploy

- **Date:** 2026-12-26
- **Symptom:** Dependabot updates merged and went live by themselves after unit
  tests and a build. Nothing opened a browser before or after, nothing could
  undo a bad one, nobody was told, and it could happen during a game.
- **Measurement:** PR #92 opened at 1:56 AM Pacific on 2026-12-21 and was
  merged at 1:57 AM. It was labelled by a rule that treated every update not
  marked "major" as safe, including one with no type at all.
- **Rule:**
  1. Every PR plays `scripts/gates/boards-and-rounds.mjs` in CI. It is a job of
     `deploy.yml`, so a failure keeps an update from merging.
  2. Only `semver-minor` and `semver-patch` are labelled `automerge`.
  3. Quiet hours are 5 PM to 2 AM Pacific and hold the merge, not the deploy.
     A run at 9:17 AM Pacific merges what waited. One update merges per run, so
     each has its own deploy and its own rollback.
  4. Every deploy, a person's included, is followed by
     `scripts/gates/live-check.mjs`. `broken` puts the previous version back.
     `database` (only Supabase is down) does not, because the old version would
     fail the same way. A crash of the check itself does not either.
  5. Any of those opens an issue labelled `deploy-failed`, assigned to the
     owner. While one is open, no update merges.
- **Code site:** `.github/workflows/deploy.yml`,
  `.github/workflows/dependabot-automerge.yml`, `.github/scripts/`,
  `scripts/gates/live-check.mjs`.

## Why the merge is held, not the deploy

A held deploy leaves merged code waiting on `master`, and the next ordinary push
at night would ship it. Holding the merge leaves nothing waiting.

## What breaking it on purpose found

With the bingo and mark messages disconnected, all 22 original checks still
passed: the app rereads every row each 5 seconds and repaired what was missed.
A game called "live messages alone" now blocks that reread for one friend, and
its two checks fail when live messages are dead. A new check is only trusted
here after it has been seen to fail.

## What it costs

- The game test adds a second CI job to every PR, and it plays on the dev server
  because the games read `window.__callout`, which production builds strip. The
  production build is only covered by the live check.
- The games are timed, so a very slow runner could fail one for no real reason.
  Re-run the job once; if it fails twice, it is real until shown otherwise.
- A deploy takes a minute or two longer, and a bad version is live until the
  check gives up (up to about three minutes).
- With several updates waiting, they go out one per CI run or morning.
- Two updates that each pass alone are not played together before the second
  ships.

## What it can't catch

- Anything behind the Discord sign-in. The check never signs in, because that
  would need a real account's session stored in a public repo's CI.
- A rollback puts back the app only. It does not undo a database migration, so
  a migration must still work with the version before it.
- GitHub turns schedules off after 60 days without repo activity. Updates that
  finish CI outside quiet hours still merge; only the morning run stops.

## Rehearsing the rollback

Actions → Deploy to Cloudflare Workers → Run workflow, with "Deploy, then
pretend the live check failed" ticked. It redeploys `master`, puts the previous
version back and opens an issue. Run the workflow again without the tick
afterwards, then close the issue.
