# 0010 — Card JSON is read through one file

- **Date:** 2026-12-31
- **Symptom:** `card_templates.items` and `.styles`, and `game_players.card_data`
  and `.marks`, are JSON columns. Postgres does not check their shape, and the
  code cast them to types and trusted them. One wrong value threw in the middle
  of a render and replaced the whole page.
- **Measurement:** The gate's `odd saved data` game plants odd rows on the mock.
  Before: Home, History, the lobby and the live board showed the error page.
  After: all nine of its checks pass, and the marks are still saved.
- **Rule:**
  1. Every read of those columns, and of the same shapes in a live message, goes
     through `src/lib/card-data.ts`. Never cast them (`as SquareItem[]`).
  2. A bad square is blanked, never removed: marks are grid positions.
  3. Take out only what is known to be wrong. A logo upload and a game swap
     write these values back, so an unfamiliar key must survive the trip.
  4. Card colors are hex. A new preset in another format needs `isHexColor`
     widened first, or its colors are dropped.
  5. `games.call_list`, `rooms.settings.winPatterns` and the same fields in a
     `game_started` message are read through the same file. One bad entry
     spoils a call list, because `calls_made` counts along it: it is dealt again
     from the round's seed. A new win pattern must be added to
     `PLAYABLE_PATTERNS`, or rooms that use it fall back to row, column and
     diagonal.
- **Code site:** `src/lib/card-data.ts`, `src/lib/__tests__/card-data.test.ts`,
  `scripts/gates/boards-and-rounds.mjs` (`odd saved data`)

Your own card with an unreadable square is dealt again from the round's seed, so
a game swap on it is lost. A friend's shows that square blank. No check
constraint was added to the columns: it would need a hand-run migration and
would not cover live messages.

Rule 5 was added later the same day. Before it, the gate's two new parts (`rules` and
`calls`) showed the error page in the lobby and on the board; after it they pass.
A call list dealt again matches the old one unless the card was edited since the
round started.
