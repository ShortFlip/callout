import { allocateMix, buildCardSet, countByLane, type LaneKey } from '@/lib/game/card-builder';
import { fisherYates } from '@/lib/game/shuffle';
import { CARD_PRESETS } from '@/lib/card-styles';
import type { CardStyles, SquareItem } from '@/types/card';
import type { CardMix, LegendEntry, LibraryItem, MixLane, Tag } from '@/types/library';

/*
 * Pure helpers behind the library page's card pane. They sit on top of
 * card-builder.ts (which owns the maths: lane counts, caps, drawing) and
 * add what the page needs around it: keeping a card stable while it is being
 * edited, reading a saved card back into the library's terms, and the legend a
 * saved card carries. No Supabase and no React, so all of it is unit-tested in
 * src/lib/library/__tests__/card-draft.test.ts.
 */

/** Trimmed, case-insensitive text key: how the library decides two items are the same. */
export function textKey(text: string | undefined | null): string {
  return (text ?? '').trim().toLowerCase();
}

/**
 * Split a parsed paste into what to insert and how many to skip.
 *
 * Skips blanks, repeats within the paste, and anything the owner already has
 * (trimmed, case-insensitive: the same rule as the DB's unique index on
 * (owner_id, lower(text))). Keeps the first spelling typed, trimmed, because
 * that is the one that ends up on the card.
 */
export function planImport(
  texts: string[],
  existingTexts: Iterable<string>,
): { fresh: string[]; skipped: number } {
  const seen = new Set<string>();
  for (const text of existingTexts) seen.add(textKey(text));

  const fresh: string[] = [];
  let skipped = 0;
  for (const raw of texts) {
    const text = raw.trim();
    if (!text) continue;
    const key = textKey(text);
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    fresh.push(text);
  }
  return { fresh, skipped };
}

/**
 * The mix lanes the page offers: every game that has items (in tag order, so
 * the first game created comes first), then No Game
 * when there are untagged items.
 */
export function laneKeysFor(pool: LibraryItem[], tags: Tag[]): LaneKey[] {
  const counts = countByLane(pool);
  const games = tags
    .filter((tag) => tag.kind === 'game' && (counts.get(tag.id) ?? 0) > 0)
    .map((tag) => tag.id);
  return counts.has(null) ? [...games, null] : games;
}

/**
 * The mix a card uses before anyone has touched the numbers: an even split
 * across the games, with No Game at 0% (spec: "No Game can join the mix as its
 * own lane, default 0%"). A library with no games at all splits across No Game,
 * so a fresh, untagged library still fills its card.
 */
export function defaultMix(lanes: LaneKey[]): CardMix {
  const hasGame = lanes.some((lane) => lane !== null);
  return {
    lanes: lanes.map((gameTagId) => ({
      gameTagId,
      count: gameTagId === null && hasGame ? 0 : 1,
    })),
  };
}

/** The requested mix, or the default when it is empty (nobody has changed a number yet). */
export function mixForBuild(requested: CardMix, lanes: LaneKey[]): CardMix {
  return requested.lanes.length > 0 ? requested : defaultMix(lanes);
}

/**
 * The real split of a set: squares per lane, counting only squares that came
 * from the library (a text-only square has no lane). First-seen order.
 */
export function mixFromSet(set: SquareItem[]): CardMix {
  const lanes: MixLane[] = [];
  for (const square of set) {
    if (!square.libraryItemId) continue;
    const key = square.gameTagId ?? null;
    const lane = lanes.find((l) => l.gameTagId === key);
    if (lane) lane.count++;
    else lanes.push({ gameTagId: key, count: 1 });
  }
  return { lanes };
}

/** One game's row in the games list: what is on the card now, and what Randomize would add. */
export interface LanePlan {
  lane: LaneKey;
  /** The mix's number for this game; 0 = not playing it tonight. */
  weight: number;
  onCard: number;
  /** Squares the next Randomize draws from this game. */
  draw: number;
  /** Items it still has to draw from. */
  left: number;
}

/**
 * What Randomize would do, game by game. The mix is the split of the WHOLE
 * card, so squares picked by hand count towards their game: 12 and 12 stays 12
 * and 12 however many of them he picks himself. Only the gap is drawn.
 *
 * `left` is the items per lane not on the card yet. A lane the mix never
 * mentions weighs 0, and is drawn from only when the others run out, because a
 * short card cannot be saved or hosted.
 */
export function planFill({
  current,
  mix,
  slots,
  left,
}: {
  current: SquareItem[];
  mix: CardMix;
  slots: number;
  left: ReadonlyMap<LaneKey, number>;
}): LanePlan[] {
  const onCard = new Map(mixFromSet(current).lanes.map((lane) => [lane.gameTagId, lane.count]));
  const textOnly = current.filter((square) => !square.libraryItemId).length;
  const keys = [...new Set([...mix.lanes.map((lane) => lane.gameTagId), ...left.keys(), ...onCard.keys()])];
  const weightOf = (key: LaneKey) =>
    mix.lanes.filter((lane) => lane.gameTagId === key).reduce((sum, lane) => sum + lane.count, 0);

  const room = new Map(keys.map((key) => [key, (left.get(key) ?? 0) + (onCard.get(key) ?? 0)]));
  const targets = allocateMix(keys.map((key) => ({ gameTagId: key, count: weightOf(key) })), slots - textOnly, room).lanes;
  // A game already past its number needs nothing, so the others share what is left.
  const needs = targets.map(({ gameTagId, count }) => ({ gameTagId, count: Math.max(0, count - (onCard.get(gameTagId) ?? 0)) }));
  const draws = allocateMix(needs, slots - current.length, left).lanes;

  return draws.map(({ gameTagId, count }) => ({
    lane: gameTagId,
    weight: weightOf(gameTagId),
    onCard: onCard.get(gameTagId) ?? 0,
    draw: count,
    left: left.get(gameTagId) ?? 0,
  }));
}

/** The mix that asks for exactly what the plan shows. */
const mixOf = (plan: LanePlan[]): MixLane[] =>
  plan.map(({ lane, onCard, draw }) => ({ gameTagId: lane, count: onCard + draw }));

/**
 * One more (+1) or one fewer (-1) square for a game. The card always fills up,
 * so the square comes from the game with the most still to draw, or goes to the
 * playing game with the fewest. Null when there is nowhere to take or put it.
 */
export function stepLane(plan: LanePlan[], lane: LaneKey, by: 1 | -1): MixLane[] | null {
  const own = plan.find((row) => row.lane === lane);
  if (!own || (by === 1 ? own.draw >= own.left : own.draw === 0)) return null;
  const total = (row: LanePlan) => row.onCard + row.draw;
  const others = plan.filter((row) => row.lane !== lane);
  const other =
    by === 1
      ? others.filter((row) => row.draw > 0).sort((a, b) => b.draw - a.draw)[0]
      : others
          .filter((row) => row.draw < row.left)
          .sort((a, b) => Number(total(b) > 0) - Number(total(a) > 0) || total(a) - total(b))[0];
  if (!other) return null;
  return mixOf(plan.map((row) => (row === own ? { ...row, draw: row.draw + by } : row === other ? { ...row, draw: row.draw - by } : row)));
}

/**
 * A game switched on or off for tonight. Off hands its squares to the games
 * still on; on gives it an even share and the rest keep their proportions.
 */
export function toggleLane(plan: LanePlan[], lane: LaneKey): MixLane[] {
  const lanes = mixOf(plan);
  const off = (plan.find((row) => row.lane === lane)?.draw ?? 0) > 0;
  const playing = lanes.filter((l) => l.gameTagId !== lane && l.count > 0);
  const share = playing.length > 0 ? Math.max(1, Math.round(playing.reduce((sum, l) => sum + l.count, 0) / playing.length)) : 1;
  return lanes.map((l) => (l.gameTagId === lane ? { ...l, count: off ? 0 : share } : l));
}

/** A name for each square while the card is being built. An old card can hold the same words twice, so repeats are numbered. */
export function squareKeys(set: SquareItem[]): string[] {
  const seen = new Map<string, number>();
  return set.map((square) => {
    const key = square.libraryItemId ?? `text:${textKey(square.text)}`;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    return nth > 1 ? `${key}#${nth}` : key;
  });
}

/**
 * Where each square sits while the card is being built. The draft is only a
 * list, so taking one off would pull every later square back a place; instead
 * a square keeps its place, a removed one leaves a hole, and new ones go in
 * the first holes. Nothing depends on the places: every player is dealt their
 * own order.
 */
export function placeSquares(before: ReadonlyArray<string | null>, keys: string[], slots: number): Array<string | null> {
  const wanted = new Set(keys);
  const places = Array.from({ length: slots }, (_, i) => {
    const key = before[i] ?? null;
    return key !== null && wanted.delete(key) ? key : null;
  });
  for (const key of wanted) {
    const hole = places.indexOf(null);
    if (hole === -1) break;
    places[hole] = key;
  }
  return places;
}

/** A library item as a square: gameTagId omitted, not null, for No Game (same as card-builder). */
export function squareFrom(item: LibraryItem): SquareItem {
  return item.gameTagId
    ? { text: item.text, libraryItemId: item.id, gameTagId: item.gameTagId }
    : { text: item.text, libraryItemId: item.id };
}

/** The items a fill may still draw: not on the card, by id or (for a text-only square) by its words. */
export function itemsLeft(pool: LibraryItem[], current: SquareItem[]): LibraryItem[] {
  const onCard = new Set(current.map((square) => square.libraryItemId).filter((id): id is string => !!id));
  const textOnly = new Set(current.filter((square) => !square.libraryItemId).map((square) => textKey(square.text)));
  return pool.filter((item) => !onCard.has(item.id) && !textOnly.has(textKey(item.text)));
}

export interface FillResult {
  /** The card as it was, with the drawn squares appended. */
  set: SquareItem[];
  /** How many squares the draw added. */
  added: number;
  /** Squares still empty because the library ran out of items. */
  shortBy: number;
}

/**
 * Fill a card's empty squares at random, never touching what is already on
 * it. This is the card builder's only random step (decision 0004): the card is
 * a list he fills, and randomness happens only when he presses Fill.
 *
 * - The draw skips every item already on the card, and any library item whose
 *   text matches a text-only square (a saved card's item the library lost).
 * - `mix` is the whole card's split (planFill), so what he picked by hand
 *   counts towards it.
 * - The drawn squares are shuffled, so the card does not fill one game at a time.
 */
export function fillEmptySquares({
  current,
  pool,
  slots,
  mix,
  rng,
}: {
  current: SquareItem[];
  pool: LibraryItem[];
  slots: number;
  mix: CardMix;
  rng: () => number;
}): FillResult {
  const empty = Math.max(0, Math.floor(slots) - current.length);
  if (empty === 0) return { set: current, added: 0, shortBy: 0 };

  const usable = itemsLeft(pool, current);
  const plan = planFill({ current, mix, slots, left: countByLane(usable) });
  const draw = { lanes: plan.map((row) => ({ gameTagId: row.lane, count: row.draw })) };
  const built = buildCardSet({ pool: usable, slots: empty, mix: draw, rng });
  return {
    set: [...current, ...fisherYates(built.set, rng)],
    added: built.set.length,
    shortBy: Math.max(0, empty - built.set.length),
  };
}

/**
 * Read a saved card's items back in library terms, so a card saved before the
 * library existed still edits and shows its games.
 *
 * Each item is matched by its libraryItemId when that item still exists, else
 * by trimmed, case-insensitive text. A match takes the library item's id and
 * current game and keeps the card's own spelling. No match keeps the text only.
 */
export function matchCardItems(
  items: SquareItem[],
  library: LibraryItem[],
): SquareItem[] {
  const byId = new Map(library.map((item) => [item.id, item]));
  const byText = new Map<string, LibraryItem>();
  for (const item of library) {
    const key = textKey(item.text);
    if (!byText.has(key)) byText.set(key, item);
  }

  const used = new Set<string>();
  const squares: SquareItem[] = [];
  for (const raw of items) {
    if (raw.isFreeSpace) continue;
    const text = raw.text?.trim();
    if (!text) continue;

    const direct = raw.libraryItemId ? byId.get(raw.libraryItemId) : undefined;
    const item = direct ?? byText.get(textKey(text));
    if (item && !used.has(item.id)) {
      used.add(item.id);
      squares.push({ ...squareFrom(item), text });
    } else {
      squares.push({ text });
    }
  }
  return squares;
}

/**
 * The legend a saved card carries: one entry per game on the card, in the
 * order the games first appear. Only game tags with a known colour and icon
 * make it in; a tag that lost either would draw nothing on the board anyway.
 */
export function buildLegend(set: SquareItem[], tags: Tag[]): LegendEntry[] {
  const legend: LegendEntry[] = [];
  for (const square of set) {
    const id = square.gameTagId;
    if (!id || legend.some((entry) => entry.gameTagId === id)) continue;
    const tag = tags.find((t) => t.id === id);
    if (!tag || tag.kind !== 'game' || !tag.color || !tag.icon) continue;
    legend.push({
      gameTagId: tag.id,
      name: tag.name,
      color: tag.color,
      icon: tag.icon,
      // Only when there is one, so a card without logos saves byte-for-byte as before.
      ...(tag.logoUrl ? { logoUrl: tag.logoUrl } : {}),
    });
  }
  return legend;
}

/**
 * The styles a card built on the library page carries: its preset's colours,
 * the preset id, and the legend of the games on it. Save Card and Host This
 * Card both write exactly this, so a hosted copy looks the same as a saved one.
 * An unknown preset id falls back to the first preset (Default).
 */
export function cardStyles(presetId: string, set: SquareItem[], tags: Tag[]): CardStyles {
  const preset = CARD_PRESETS.find((p) => p.id === presetId) ?? CARD_PRESETS[0];
  return { ...preset.styles, preset: preset.id, legend: buildLegend(set, tags) };
}

/** What Save writes into card_templates.items: text plus the library link, nothing else. */
export function itemsForSave(set: SquareItem[]): SquareItem[] {
  return set.map((square) => ({
    text: square.text,
    ...(square.libraryItemId ? { libraryItemId: square.libraryItemId } : {}),
    ...(square.gameTagId ? { gameTagId: square.gameTagId } : {}),
  }));
}
