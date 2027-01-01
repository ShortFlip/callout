# Design directions log

## 2027-01-01: Home, round 1 (open brief, no named looks)

His words: "Things just kind of look like AI slop at this point... it looks generic." "Just the home is kind of generic and weird."
"I would like to see what you would come up with based upon the feature set that I have."

| Label | What leads | Ground | Result |
|---|---|---|---|
| A | Tonight's card, every square readable; each card has its own paper color | Deep teal | None picked |
| B | Tonight's games as on/off switches; cards rank by squares still in play | Cobalt (first drawn in wine, changed because C was also wine) | None picked |
| C | The crew's wins as a scorecard, hosting on the right | Burgundy | None picked |

All three use the mock's made-up data. Claude's pick: A's page with B's switches.

His verdict: "strikingly similar" to Voxal. "I'm not a huge fan of it... I don't want them to always come out and look the same."
Cause, as best understood: every builder read the same preferences file, whose surface, color and button rules add up to one look, and the
brief repeated "not near-black or flat gray". The `design-directions` skill was changed the same day.

## 2027-01-01: Home, round 2 (same idea, three different sources)

Kept from round 1: the big readable card and the game switches. Each page started from a real source outside his apps.

| Label | Source | How it is built | Result |
|---|---|---|---|
| D | Live sports and motorsport broadcast graphics | Black page, hard-edged color squares, a huge cut number, light type for off and heavy for on | See verdict |
| E | Screen-printed gig posters | One ink drawing on pale stock: a long dog whose side is the card. Has a dark version | See verdict |
| F | Video game title screens | A night island from above; each game is a lit district | See verdict |

Claude's pick: D. Mock pages: `.design/refs/home-2027-01-01/` (not committed).

His verdict: "definitely in the wrong direction. The only thing that kind of looks cool is the game title screen." On D, as read: "something I never
want. Things don't match up. That's all over the place." On E: "it's cute... but I'm not digging that at all either." Next: find out which parts
of F he likes, then refine one page.

He then explained: "it looked unique and they all kind of followed suit with that style... There isn't one specific thing in here that I like... I
wouldn't go with this, but I like that the overall style looks similar." So the lesson is uniformity, not F's look.

## 2027-01-01: round 3 (one style, three screens, no choices)

"Lit and unlit": one rule for every part, two light colors, one line, one font. Home, Live Round and Bingo drawn together from shared parts, so the
sameness can be judged. Claude's call after two missed sheets.

His verdict: "this is better, but I don't like these little ticket style bingo cards. It needs to look like a bingo, square. That's the entire point.
At least everything's uniform, and the stuff that's scattered on the back looks confusing. It's a little too much."

Round 4 (`.design/refs/lit-unlit-square/`, not committed): every card is a true square with plain corners. The falling shapes are gone; a win gets
one 1.5 second burst by the announcement, never behind a board. The background light is turned down.

His verdict on round 4: "this is better, but you don't have to follow the same format. The card doesn't always have to be on the left... It needs to
look cleaner. I don't like a lot of corners like that... Feel free to get a little creative."

Round 5 (`.design/refs/clean-cards/`, not committed): each card is one solid square split by thin gaps, marks fill the whole cell, outlines and glow
are gone, and most buttons are plain words. Each screen has its own layout: Home puts the chosen card between its neighbors, Live Round seats friends
around your card, Bingo puts the winner's card beside yours. "Corners" was read as too many outlined boxes.

His verdict on round 5: "this looks better... Definitely more in this direction. Not necessarily these colors." Home: he could not tell the side cards
from the main one, and the games list has to match symbols on the cards. Live Round: three friends split two and one looked odd. Bingo "works".

Round 6 (`.design/refs/clean-cards-2/`, not committed): game symbols on every readable square, in the same color as the games list; "Use This Card"
under Home's other cards; friends in one even column on the left and games on the right. Color trials on Live Round: A green felt, B paper, C plum.

His verdict on round 6: better; "subtle rounding is definitely preferred". Colors "feel too drastic": no green felt; coral and mint, paper and plum
are only okay. Bingo's side-by-side cards make sense to him.

Round 7: same layout, six calmer color sets on Live Round, numbered 1 to 6.

His verdict on round 7: slate and apricot "a good combination"; warm charcoal "looks okay too"; graphite "too dark"; the light ones "are okay too".
He asked whether there can be several. Plan: four themes in the picker, Slate (default), Warm Charcoal, Cool Light, Warm Light.

Round 8 (`.design/refs/slate-all/`, not committed): Lobby, You Win, Game Over, History, Leaderboard and Library drawn in Slate.

His verdict on round 8: too many words that could be glyphs (New Card, Library, Leaderboard, History); his name should be his Discord picture; lobby
fine but wants everyone's pictures; winning "needs to be a bit more congratulatory", like the earlier banner; History "looks pretty good"; Leaderboard
fine; rethink the Library and keep randomize. Show Home first.

Round 9 (`.design/refs/slate-icons/`, not committed): icon buttons with name tooltips, pictures beside every name, a full-width win banner with
confetti held inside it, and a Library built on per-game counts plus one big Randomize button that fills only empty squares (decision 0004 rule 3).

His verdict on round 9: Library after randomize "perfect"; Live Round, Lobby, bingo and the rest good. Home has no Callout logo; the room code, join
and start-without-a-card controls should be glyphs; two names in the lobby (room name and card name) confused him.

Round 10 (`.design/refs/slate-logo/`, not committed): his existing logo on every screen, drawn in the theme's two colors (proposed); join controls as
icons; the lobby shows only the card's name. Proposed: drop the optional room name when hosting.

His verdict on round 10: "Yes, build it." Built in three parts; part 1 is the look, sign-in, Home, Lobby and the round (decision 0013). Left out: Start
Without A Card, because a room has to have a card.
