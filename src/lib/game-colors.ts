import { Bomb, CarFront, Crosshair, Flame, Gamepad2, Skull, Swords, Target, type LucideIcon } from 'lucide-react';
import type { GameColorKey, GameIconKey } from '@/types/library';

/**
 * The colour each game was given before the 2027 look. Nothing draws with them
 * now (decision 0013: every symbol is one colour, and its shape tells games
 * apart), but the key is stored with every game and every saved card, and a
 * card's legend still uses it to tell a real game from a broken row.
 */
export const GAME_COLORS: Record<GameColorKey, string> = {
  sky: 'oklch(0.64 0.15 240)',
  cyan: 'oklch(0.61 0.11 200)',
  rose: 'oklch(0.62 0.22 8)',
  orange: 'oklch(0.66 0.19 38)',
  pink: 'oklch(0.66 0.21 345)',
};

/**
 * The corner marker for each game icon key. Lookalike glyphs only (a car for
 * Rocket League, a crosshair for Call of Duty): real game logos are
 * trademarked art and the repo is public.
 */
export const GAME_ICONS: Record<GameIconKey, LucideIcon> = {
  flame: Flame,
  crosshair: Crosshair,
  // The front view, not lucide's side-view Car: at the 16px board marker the
  // side view is a thin strip that reads as a van; the front view fills the
  // square and reads as a car head-on, which is how Rocket League shows one.
  car: CarFront,
  target: Target,
  swords: Swords,
  gamepad: Gamepad2,
  // Added 2026-09-24 so a shooter or a party game has an obvious pick too.
  // Keys are plain text in tags.icon, so a new key needs no migration.
  skull: Skull,
  bomb: Bomb,
};

// Picker order. Derived from the records rather than listed again so a key
// added to the type (and therefore to the Record) can never be missing from a
// picker. Object key order is insertion order, so this order is stable.
export const GAME_COLOR_KEYS = Object.keys(GAME_COLORS) as GameColorKey[];
export const GAME_ICON_KEYS = Object.keys(GAME_ICONS) as GameIconKey[];

/** Narrow a `tags.color` column (plain text in the DB) to a known key. */
export function isGameColorKey(value: unknown): value is GameColorKey {
  return typeof value === 'string' && Object.hasOwn(GAME_COLORS, value);
}

/** Narrow a `tags.icon` column (plain text in the DB) to a known key. */
export function isGameIconKey(value: unknown): value is GameIconKey {
  return typeof value === 'string' && Object.hasOwn(GAME_ICONS, value);
}
