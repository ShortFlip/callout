# DESIGN.md — Callout

Design intent for the Callout bingo app. Both parts are binding. Where Part 2 is
silent, do not fill the gap with framework defaults: ask before inventing.

Written 2026-09-07 from Ryann's own description of game night. Where something
below is a guess rather than his words, it is marked *(guess)*.

---

## Part 1 — UX

### The moment

Three to five friends in a Discord call, playing Call of Duty or Rocket League
on the main monitor. Callout lives in a browser window on the **second
monitor, always visible**, possibly sharing that monitor with Discord. Nobody
is looking at it most of the time. When something on the card happens, someone
calls it out on voice, everyone glances over, marks the square, and goes back
to the game. The mouse hand is busy; the glance is a second or two.

Design consequences:

- The window is **glanceable, not studied**. State must read from across the
  room: whose square just lit, who is close, who won.
- Every interaction is **one click, no confirm**. Nothing may steal focus from
  the game or demand a decision.
- The app is **desktop only**. No mobile work, ever. Assume ~1280×800 minimum
  and a window that may be half a monitor wide.

### Primary verb

**Mark a square.** Everything else (creating cards, resetting, history,
leaderboard) is setup or aftermath. When two things compete for space or
prominence, the board wins.

### Frequencies

| Action | How often | Treatment |
|---|---|---|
| Mark a square | Many times per night, a few seconds each | Big targets, instant feedback, no confirmation |
| Glance at who is close | Constantly, passively | Ambient, always on screen, no click |
| Someone hits bingo | A few times per night, "usually someone gets there quick" | The one moment allowed to be loud |
| Reset for a new round | Right after each bingo | One click for the host, zero for everyone else |
| Join a room | Once per night per person | Paste a link or type a code; no account, no friction |
| Rejoin after a refresh or crash | Occasionally, mid-round | Automatic; land back on the same board with marks intact |
| Create or edit a card | Rarely; before the night, or reused | Can live behind a click |
| History / leaderboard | Rarely | Aftermath; off the game screen entirely |

### Opening state

- **First visit:** name prompt, then the landing. This already exists and is fine.
- **Returning during a night:** the landing must show a **Rejoin** chip for
  the last room you were in, above the join box. One click back into the game.
  Today this does not exist; the landing has no memory of the last room.
- **Arriving via a link:** `/room/CODE` already skips code entry. The host
  screen must offer a **copy link** button, not just the bare code, so pasting
  into Discord is the normal join path.

### Success definition

A friend who just got kicked out of their browser is back on their board, with
their marks, in under five seconds and without asking the host anything.
Everyone can see everyone's board without asking anyone to verify. When
someone hits bingo the whole window makes it obvious, and play continues to the
second winner without the host doing anything.

### Tolerated failures

- A mark lost in the last half-second before a crash is fine. Losing the
  whole board is not.
- Other players' boards being a second or two stale is fine. Them showing
  0/25 after a refresh is not.
- A missed sound effect is fine. A missed bingo announcement is not.

### "Never make me"

- Never make me confirm a mark, a reset, or a rejoin.
- Never cover my board with a modal I have to dismiss while the round is still
  live. A win is a banner and a fanfare, not a wall.
- Never make me type a room code I was already in.
- Never make me verify someone else's bingo by asking them to screenshot.
- Never show me history or leaderboard chrome on the game screen.

### Structure decision

Two genuinely different structures were considered.

**A. Scoreboard (chosen; confirmed by Ryann 2026-09-07 from the mockup canvas).** My board is the hero, filling most of the window.
A column on the left (on the right until 2027-01-01) holds every other player's
board as a live miniature, readable at a glance, plus name and progress. It is the
"everyone's board on one sheet" request. A win is a full-width banner across the top
with confetti, and a friend's winning card opens beside mine; my board stays playable
so the second winner can still happen.

**B. Arena (rejected).** Every board the same size in a grid, mine outlined.
Feels like a spectator view and makes the primary verb worse: my squares shrink
to fit four other boards, and marking becomes fiddly at half-monitor width.
Looking at other boards is passive and constant; marking is active and
frequent. Active wins the pixels.

Also rejected: keeping today's fullscreen win overlay. It blocks the board
until the host clicks, which contradicts the play-to-two-winners rule already
in use.

### State coverage

Every screen must handle all of these, not just the happy path:

| State | Where | Behavior |
|---|---|---|
| Empty | Lobby with one player | Big room code + copy link, "waiting for friends" with the invite as the only CTA |
| Loading | Room page on refresh | Skeleton of the board shape, not a spinner; marks pop in when restored |
| Reconnecting | Realtime dropped | "Round 1, Live" turns into "Round 1, Reconnecting" in my color; board still markable, syncs on return |
| Partial | A player's marks not yet received | Their miniature is dimmed with "Waiting For Their Card", never 0/25 |
| Error | A write failed | Toast, board unaffected, retry silently |
| Dense | 6×6 card, 5 players | Friends' boards shrink so everyone fits; mine never drops below a markable size |
| Won | One bingo, round live | Banner + confetti + the winner's card in full; my board stays interactive |
| Round over | Host reset | Board flips to the new card with the round-start sound, no dialog |
| Night over | Host ended | Game Over with Play Again (host) or waiting copy (others) |

### Rejoin, specifically

What is restored today: the card, my marks, calls, winners. What is lost:
other players' marks (broadcast only), the round start time, and the landing
page has no memory of the room. The upgrade persists other players' marks
from the database on reconnect and adds the last-room chip. These are UX
requirements, not polish.

---

## Part 2 — Visual

**Status: rebuilt 2027-01-01.** Ten rounds of mocks with Ryann replaced the 2026-09
look (neon glow, glass panels, six themes). Why, and what it replaced:
`docs/decisions/0013-two-colors-solid-squares.md`. Every screen is built this way.
Anything not covered here gets asked about, not filled in with a framework default.

### The idea

A bingo card is a square, so the card is the picture on every screen. It is one
solid square split by thin gaps, and a mark fills its square completely. Nothing
else on the page is a box: names, scores and controls sit straight on the room
color.

### Two people colors

| Token | Means |
|---|---|
| `--primary` (mine) | My marks, my name, my status, the one main button, every game symbol |
| `--theirs` | Everyone else's marks, names, status, and their win |
| `--ink` | Words on a filled square, button or banner |
| `--room` / `--card` | The page / every unmarked square |
| `--foreground` / `--muted-foreground` | Words / quiet words |

Every other token in `globals.css` is mixed from these, so a theme is seven values.
Never add a third accent. Four themes, all in `src/lib/theme.ts`: **Slate** (default),
**Warm Charcoal**, **Cool Light**, **Warm Light**. A theme never changes layout, size
or radius. Ruled out: green felt, anything near black, and bright or "drastic" sets.

Card styles (Default, Classic, Neon, Slate) are separate: they recolor the squares of
a full card through the same variables, and symbols take the style's text color.

### Board

- 2px gaps, 10px corners on the whole card, no outline, no frame, no shadow.
- Symbol above the words, both centered. Every game's symbol is one color; the shape
  tells games apart, and the same color in the games list makes that list the key.
  A full-color logo keeps its own colors.
- Lit: solid, ink words, weight 600. Called but unmarked (Traditional): a 3px ring.
- Won: the winning line stays solid, other marks drop to 28%, other words go quiet.
- Another player's board in the list has no words, only marks.

### Type and size

Jost everywhere, 400 and 600. JetBrains Mono only for claim codes; room codes never
contain 0, O, 1, I or L, so they use Jost. Numbers are tabular.

| Role | rem |
|---|---|
| Captions, tooltips | .9375 |
| Body, squares | 1.0625 |
| Names, card titles | 1.75 |
| Win headline | 4.75 (a friend), 5.5 (me) |
| Room code in the lobby | 6.5 |

Rebuilt screens (`.fit-screen`) grow with the window: 1rem is 16px at 1280×800, never
under 14 or over 28. Nothing is under 13px except words inside a square, which are
fitted to the square with a floor of 11. Boards fill a size container (`.board-space`),
so no window clips or scrolls one.

Corners are soft and few: cards 10, buttons 8. Spacing stays on the 4px scale.

### Controls

- **One main button per screen**, filled, always the next step.
- **Everything else is an icon** (`IconButton`, `IconLink`), named on hover and to
  screen readers by the same label. Two exceptions keep words: Copy Invite Link in
  the lobby, and Use This Card.
- People are pictures first: their Discord picture, or initials in their color.
  A crown marks the host.
- The top line is the same everywhere: logo, then the room or the way back, then
  icons, with your own picture last. The logo is drawn in the theme's two colors.

### Screens

- **Sign-in:** logo, name, one button, and a won card.
- **Home:** tonight's card full size in the middle, the next ones either side. Wins
  bottom left, join bottom right, Rejoin in the top line while a room is live.
- **Lobby:** the code and the people on the left, the card they will play on the right.
- **Round:** friends in one column on the left, my board in the middle, games on the
  right (and the caller's tools in Traditional). Friends never sit on both sides.
- **A friend wins:** their card, with its words, beside mine. Everyone else on the right.
- **I win:** my card stays in the middle and New Round becomes the main button.
- **Game Over:** the winner's band ("You Won Round 2!"), the winner's card with its
  words, then everyone else's marks with picture, name and score. Nobody won: the
  words Game Over, and my card leads.
- **History:** nights on the left, one card full size, and everyone's small cards on
  the right; clicking a small card opens it. A night with several rounds gets one
  numbered square a round, filled in the winner's color.
- **Leaderboard:** one row a player and one square a game, filled for a win. Every
  row shares one scale, and past 40 games the squares run together as a bar.
- **Library:** the card being built, full size, on the left; clicking a square takes
  it off. On the right, tonight's games with how many squares each gets, Randomize, and
  every item. An item on the card is lit and ticked. Randomize is the main button until
  the card is full, then Host This Card is. Changing items (rename, game, tags, delete)
  is behind Select Items.
- **Swapping a game mid-round:** what comes off on the left, what goes on on the right,
  numbered in the order they pair up.
- The icon of the page you are on is in your color.

### The bingo moment

One loud moment. A solid band in the winner's color drops in under the top line in
300ms and takes its space from the boards, never covering them. Confetti falls inside
the band, behind the words, and settles along its bottom edge; the fanfare plays.
Mine stays playable. Second place replays the confetti and the sound and fills in the
second line. Reduced motion shows the band and the settled confetti with no movement.

### Motion

150ms on hover and marks, 300ms on the banner, and the cards flip in when a round
starts. Everything respects reduced motion.

### Rulings

- **Ruled out in the mocks (2027-01-01).** Ticket-shaped cards ("It needs to look like
  a bingo, square"); confetti or shapes scattered over the page; lots of outlined
  boxes; friends split across both sides; a page of words where icons would do.
- **Room names are gone (2027-01-01).** A room name beside a card name read as two
  names for one night. Hosting no longer asks; old nights keep theirs in History.
- **Game Over links to tonight's history (2026-09-24).** Everyone gets a Tonight's
  Results button. It opens `/history?night=<room id>` with that night selected.
- **History card snapshot (2026-09-24).** 480px wide so every word fits whole; it must
  not shrink back to a thumbnail.
- **Games have no color of their own (2027-01-01).** The Library was the last place that
  drew them. New Game asks for a name and a symbol.
- **Card builder is a list he fills (2026-10-01).** New cards start empty and
  Randomize is the only random step. See docs/decisions/0004.
- **Game logos (2026-10-02).** An uploaded one-color logo is drawn as a silhouette;
  only a logo uploaded as full color keeps its own pixels.
- **Host takeover (2027-01-01).** When the host has been gone a minute, "Ryann Dropped
  Out" and Take Over stand where the host's own buttons sit. A returning host gets a
  quieter Take Back.
