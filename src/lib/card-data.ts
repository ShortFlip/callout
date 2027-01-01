import type { Json } from '@/lib/supabase/types';
import type { CardStyles, SquareItem } from '@/types/card';
import type { WinPattern } from '@/types/game';
import type { LegendEntry } from '@/types/library';

/*
 * The one place a card's JSON becomes typed data: card_templates.items and
 * .styles, game_players.card_data and .marks, a round's call list and a room's
 * win patterns, and the same shapes inside live messages. Postgres checks none
 * of it, and a wrong type throws in the middle of a render, which takes the
 * whole page down. So every read goes through here, and everything past it can
 * trust the types.
 *
 * Two rules keep a real card safe:
 *
 * - A bad square is blanked, never removed. Marks are grid positions, so
 *   dropping one square would slide every later mark onto the wrong one.
 * - Only what is known to be wrong is taken out. Some of these values are
 *   written back (a logo upload rewrites styles, a swap rewrites card_data),
 *   so anything merely unfamiliar stays as it was.
 */

/** The biggest board is 6×6, so no mark sits past its last square. */
const MAX_SQUARES = 36;

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The object without the named fields that fail their check; the same object when all pass. */
function dropBad(value: Fields, checks: Record<string, (field: unknown) => boolean>): Fields {
  const bad = Object.keys(checks).filter((key) => value[key] !== undefined && !checks[key](value[key]));
  if (bad.length === 0) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !bad.includes(key)));
}

const isString = (value: unknown) => typeof value === 'string';
/** Every color the app has ever saved: the presets, and the old editor's native color input. */
const isHexColor = (value: unknown) =>
  typeof value === 'string' && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);

const SQUARE_CHECKS = {
  text: isString,
  imageUrl: isString,
  libraryItemId: isString,
  gameTagId: isString,
  isFreeSpace: (value: unknown) => typeof value === 'boolean',
  originalIndex: (value: unknown) => Number.isInteger(value),
};

const STYLE_CHECKS = {
  preset: isString,
  cardBg: isHexColor,
  squareBg: isHexColor,
  squareBgMarked: isHexColor,
  squareBgFree: isHexColor,
  gridLine: isHexColor,
  textColor: isHexColor,
  legend: Array.isArray,
};

/** A list of squares, position for position. Anything that is not a list is an empty one. */
export function parseSquares(value: unknown): SquareItem[] {
  if (!Array.isArray(value)) return [];
  return value.map((square: unknown) => (isObject(square) ? dropBad(square, SQUARE_CHECKS) : {}) as SquareItem);
}

/**
 * A player's stored card when every square on it can be read, else null, so the
 * caller can fall back to a good copy. A square saved blank on purpose
 * (`text: ''`, from a template with too few items) counts as readable.
 */
export function parseWholeCard(value: unknown): SquareItem[] | null {
  const card = parseSquares(value);
  const readable = card.every((square) =>
    square.isFreeSpace === true || square.text !== undefined || square.imageUrl !== undefined);
  return card.length > 0 && readable ? card : null;
}

/** Marked grid positions, each once. */
export function parseMarks(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value as unknown[])].filter(
    (mark): mark is number => Number.isInteger(mark) && (mark as number) >= 0 && (mark as number) < MAX_SQUARES,
  );
}

/**
 * The games on a card. An entry needs an id and a name; its color and icon
 * keys are left alone even when this build does not know them (resolveEntry
 * draws those plain), because a logo upload saves this list back.
 */
function parseLegend(legend: unknown[]): LegendEntry[] {
  return legend
    .filter((entry): entry is Fields => isObject(entry) && isString(entry.gameTagId) && isString(entry.name))
    .map((entry) => dropBad(entry, { logoUrl: isString }) as unknown as LegendEntry);
}

/** A card's look. A color that is not a hex color falls back to the theme's. */
export function parseStyles(value: unknown): CardStyles {
  if (!isObject(value)) return {};
  const styles = dropBad(value, STYLE_CHECKS) as CardStyles;
  return styles.legend ? { ...styles, legend: parseLegend(styles.legend) } : styles;
}

/**
 * A round's call order, or null when any of it can't be read, so the caller can
 * deal it again from the round's seed. One bad entry spoils the whole list:
 * games.calls_made counts along it, so a gap would change which item was called.
 */
export function parseCallList(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const readable = value.every((index: unknown) => Number.isInteger(index) && (index as number) >= 0);
  return readable ? (value as number[]) : null;
}

/** Every pattern checkWin can match. 'custom' is in the type but was never built. */
const PLAYABLE_PATTERNS: readonly unknown[] = ['row', 'column', 'diagonal', 'four_corners', 'blackout'];

/** What wins in a room. With nothing playable left it is the usual three, so a night can always be won. */
export function parseWinPatterns(value: unknown): WinPattern[] {
  // In the room's own order: a bingo is named after the first pattern that matches.
  const playable = Array.isArray(value)
    ? value.filter((pattern: unknown): pattern is WinPattern => PLAYABLE_PATTERNS.includes(pattern))
    : [];
  return playable.length > 0 ? playable : ['row', 'column', 'diagonal'];
}

/** A card_templates row with its JSON columns checked. */
export function parseCardRow<T extends { items: Json; styles: Json }>(row: T): T {
  return {
    ...row,
    items: parseSquares(row.items) as unknown as Json,
    styles: parseStyles(row.styles) as unknown as Json,
  };
}
