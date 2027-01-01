# Plan: host takeover (#98), then honest win places (#95)

**Status:** approved 2027-01-01. PR 1 is live (#116). PR 2 is built and waits for its migration. Two PRs, one at a time.
A look pass follows as its own piece of work. Discord ideas stay parked; #97 stays open.

## Decided with Ryann (2027-01-01)

- After the host has been gone one minute, everyone still in the room sees **Take Over**. First click wins.
- A returning host sees **Take Back**. Control never moves without a click.
- Dropped from the punch list: auto-close abandoned nights, gold desk lights, Stream Deck host controls, Keep This Style.

## PR 1: host takeover (#98)

**Data.** New nullable column `rooms.acting_host_id`. Whoever it names has the controls; empty means the
original host does. `host_id` never changes, so card ownership, History and the host's saved setup are untouched.

**Taking over.** One database function swaps the holder only if it is still who the caller thinks it is, so two
clicks at once produce one host and the loser is told who got it. It accepts only an approved friend, acting as
themselves. It cannot check that the host is really gone; friends trust each other (decision 0009).

**When the button shows.** The current holder has been missing from the room's presence list for 60 seconds
while this tab's own connection was live. A tab that is itself reconnecting never offers it. If the
stand-in drops too, the same rule offers the button again.

**What moves.** Everything the host can do in the lobby, in a round and on Game Over: Start, New Round, End Night,
Swap, Style and calling items. Swap keeps reading the original host's library, since the stand-in's has other squares.

**Keeping tabs in step.** A room broadcast, the existing `rooms` change listener for a tab that missed it, and a
reread on reconnect. Each host action checks the holder first, so a stale tab gets a message, not a second round.

**Screens.** Sketch for approval before any interface code: Take Over, Take Back, and who is hosting now.

**Gate cases.** Host leaves and a friend takes over, then starts a round and ends the night; two friends click at
once; the host returns and takes it back; a short drop shows no button; a reconnecting tab shows no button.

## PR 2: honest win places (#95)

**Data.** New nullable column `game_players.win_pattern`, so second place's pattern survives first place's take-back.

**Claiming.** One database function locks the round, gives the next free place, and sets the round's status and
pattern from the saved wins. A retry returns the place already given. Taking a win back uses a matching function that closes
the gap and reopens the round only if no wins remain.

**What players see.** The banner, sound and confetti still fire at once. The place is settled when the database
answers, and every tab then shows that place. If saving is stuck, today's "not saved yet" message stays.

**Tie rule (proposed).** First to reach the database is first. PC clocks can disagree, so they don't decide. The
cost: someone whose connection drops at the moment of their bingo can lose first place.

**Win detection stays in the player's tab** (decision 0002). Only the place and round status move, so this needs a
decision file and an edit to the CLAUDE.md index line.

**Not included.** Past rounds already saved with two first places. Checking for them reads live data and needs a separate go.

**Gate cases.** Two bingos inside the broadcast delay; first place takes back as second wins; a win
saved twice; a win saved after a dropped connection.

## Both PRs

- Each migration is tested on real Postgres (PGlite, already installed), because the mock has no database rules.
  The mock gets matching stand-in functions.
- Each migration only adds things, so the version before it keeps working (decision 0008).
- A separate read-only review looks for ways to lose wins or marks before the PR opens.
- `npm test`, type check, lint and `scripts/gates/boards-and-rounds.mjs` pass before shipping.
- No new dependency. A build report follows each PR.
- **Needs Ryann:** paste each migration into the Supabase SQL Editor just before its merge, away from a game night.

## Done when

Both issues are closed, both gates pass, and Ryann has tried one takeover with a friend on the live site.
