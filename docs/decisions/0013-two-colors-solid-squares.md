# 0013 — Two people colors and solid squares

- **Date:** 2027-01-01
- **Symptom:** Ryann: "Things just kind of look like AI slop at this point… it looks
  generic." Home read worst: a headline, two equal panels and a strip of tiles, with
  the bingo card as a thumbnail.
- **Measurement:** Ten rounds of mocks on the fake data. Glow, glass, six hues and a
  color per game and per player were each doing a job no one could name; the version
  he approved has two colors and no panels.
- **Rule:**
  1. Color means whose it is: `--primary` is mine, `--theirs` is everyone else. No
     third accent, and no color per game or per player on a game screen.
  2. A theme is the seven values at the top of `globals.css`. Everything else is
     mixed from them, so a new theme is one block plus a line in `theme.ts`.
  3. Boards are drawn by `.board` and `.square` only, at any size. A caller gives the
     board a width; it never restyles squares.
  4. My board is one element in every round layout, keyed on the game id. A win
     resizes it. Moving it in the tree would deal the card again mid-round.
  5. `.call-flip` holds my board and nothing else clickable: the game gate counts its
     buttons as my squares.
  6. Hosting does not ask for a room name. `rooms.name` stays, because old nights
     have one.
- **Code site:** `src/app/globals.css`, `src/lib/theme.ts`, `src/components/board/`,
  `src/components/game/GameView.tsx`, `src/lib/game/frame.ts`

## Note

Saved themes from before this change no longer exist. Latte becomes Warm Light and
every other one becomes Slate, on the next page load (`getSavedTheme`).

`canvas-confetti` is gone. The banner holds its own confetti (`WinConfetti.tsx`), which
full-page bursts could not do: they fell over boards still being played.

A mock showed "Start Without A Card" on Home. It was not built: a room has to have a
card (`template_id`, decision 0003), and the lobby, New Round and reconnecting all
read it.
