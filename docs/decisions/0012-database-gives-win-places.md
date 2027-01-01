# 0012 — The database gives out win places

- **Date:** 2027-01-01
- **Symptom:** Two bingos within the broadcast delay both saved first place, and
  a first winner unmarking just as the second won could leave a round with a
  winner marked `active`, so History named a winner the leaderboard skipped
  (issue #95).
- **Measurement:** The gate's `win places` game holds requests back so the two
  really overlap, in both orders. `claim_win` and `retract_win` run on real
  Postgres in `win-places.test.ts`.
- **Rule:**
  1. The winner's tab still decides that it is a win (0002) and celebrates at
     once. It never works out its own place.
  2. Wins are saved only through `claim_win()` and taken back only through
     `retract_win()`. Both lock the round, number the winners without gaps, and
     work out the round's status and pattern from the saved wins. Nothing else
     writes `won`, `finish_position` or `win_pattern`.
  3. First to reach the database is first. PC clocks can disagree, so they do not
     decide.
  4. A winner in the store has no `finishPosition` until the database answers.
     The win is then broadcast again with its place, and `addWinner` reorders.
  5. Each claim has an id, and a take-back records it (`taken_back_claim`). A
     request the tab gave up on can still land, and must not undo what came after.
- **Code site:** `supabase/migrations/20270102000000_win_places.sql`,
  `src/lib/game/own-row.ts` (`claimWin`), `src/components/game/RoomClient.tsx`
  (`handleBingoClaim`, `handleBingoRetract`), `src/stores/gameStore.ts`
  (`addWinner`)

## Note

The cost of rule 3: someone whose connection drops at the moment of their bingo
can lose first place to a friend who finished after them. Ryann accepted this
with the plan.

`game_players.win_pattern` is null on rows saved before this, so readers fall
back to the round's pattern. Old rounds saved with two first places are left
alone; finding them means reading live data, which needs its own go.
