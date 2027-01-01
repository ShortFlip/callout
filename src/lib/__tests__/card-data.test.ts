import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseCallList, parseCardRow, parseMarks, parseSquares, parseStyles, parseWholeCard, parseWinPatterns,
} from '@/lib/card-data';
import { CARD_PRESETS } from '@/lib/card-styles';
import { applyGamePlayers, type GamePlayerRow } from '@/lib/game/game-players';
import { generateCallList } from '@/lib/game/call-list';
import { enterRound } from '@/lib/game/enter-round';
import { buildGameSetup } from '@/lib/game/game-setup';
import { generateCard } from '@/lib/game/shuffle';
import { gamesOnCards } from '@/lib/game/swap-games';
import { loadSavedCards, patchCardLegends } from '@/lib/library/api';
import { matchCardItems } from '@/lib/library/card-draft';
import { cardSplit } from '@/lib/library/hosting';
import { cardLegend } from '@/lib/library/legend';
import { useGameStore } from '@/stores/gameStore';
import type { GameStartedPayload } from '@/types/game';
import type { SquareItem } from '@/types/card';

const supabase = vi.hoisted(() => ({ rows: [] as unknown[], updates: [] as unknown[] }));
vi.mock('@/lib/supabase/client', () => ({
  // Just enough of the query builder for loadSavedCards and patchCardLegends.
  createClient: () => ({
    from: () => {
      let result: unknown[] = supabase.rows;
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        update: (patch: unknown) => {
          supabase.updates.push(patch);
          result = [{ id: 'card' }];
          return query;
        },
        then: (resolve: (value: unknown) => void) => resolve({ data: result, error: null }),
      };
      return query;
    },
  }),
}));

const pool: SquareItem[] = Array.from({ length: 24 }, (_, i) => ({ text: `Item ${i}`, gameTagId: 'rl', libraryItemId: `lib-${i}` }));
const dealt = generateCard(pool, 'seed', 'me', 5, 'full', true);
const entry = { gameTagId: 'rl', name: 'Rocket League', color: 'sky', icon: 'car' };
/** Passes JSON.parse, but throws when anything turns it into a string. */
const unprintable = { toString: null };
const notLists = [null, undefined, 5, 'text', {}, { length: 2 }];

afterEach(() => {
  useGameStore.getState().resetGame();
  supabase.rows = [];
  supabase.updates = [];
});

describe('a good card comes out exactly as it went in', () => {
  it('squares, a dealt card and marks', () => {
    expect(parseSquares(pool)).toEqual(pool);
    expect(parseWholeCard(dealt)).toEqual(dealt);
    expect(parseMarks([0, 12, 24, 35])).toEqual([0, 12, 24, 35]);
  });

  it('keeps fields this build does not know', () => {
    const old = { text: 'Old', clue: 'a hint' };
    expect(parseSquares([old])).toEqual([old]);
    expect(parseStyles({ preset: 'retro', font: 'serif' })).toEqual({ preset: 'retro', font: 'serif' });
  });

  it.each(CARD_PRESETS)('the $id style, with its legend', ({ styles }) => {
    const saved = { ...styles, legend: [entry] };
    expect(parseStyles(saved)).toEqual(saved);
  });

  it('keeps a legend entry whose color or icon this build does not know', () => {
    const future = { gameTagId: 'x', name: 'X', color: 'teal', icon: 'rocket' };
    expect(parseStyles({ legend: [future] }).legend).toEqual([future]);
  });

  it('a call order and win patterns', () => {
    const order = generateCallList(24, 'seed');
    expect(parseCallList(order)).toEqual(order);
    expect(parseCallList([])).toEqual([]);
    expect(parseWinPatterns(['blackout'])).toEqual(['blackout']);
    expect(parseWinPatterns(['four_corners', 'row'])).toEqual(['four_corners', 'row']);
  });

  it('reads a square left blank on purpose as part of a whole card', () => {
    expect(parseWholeCard([{ text: '' }, { text: 'a' }])).toHaveLength(2);
  });
});

describe('a bad value costs only itself', () => {
  it('blanks a bad square in place, so marks keep their squares', () => {
    expect(parseSquares([null, { text: { a: 1 }, gameTagId: 'rl' }, 7, ['x'], { text: 'ok' }]))
      .toEqual([{}, { gameTagId: 'rl' }, {}, {}, { text: 'ok' }]);
  });

  it.each(notLists)('reads %j as no squares, no card and no marks', (value) => {
    expect(parseSquares(value)).toEqual([]);
    expect(parseWholeCard(value)).toBeNull();
    expect(parseMarks(value)).toEqual([]);
    expect(parseCallList(value)).toBeNull();
    expect(parseWinPatterns(value)).toEqual(['row', 'column', 'diagonal']);
  });

  it('does not trust a call order with one bad entry', () => {
    for (const bad of [null, '3', -1, 1.5]) expect(parseCallList([0, bad, 2])).toBeNull();
  });

  it('keeps the win patterns it knows, and the usual three when none are left', () => {
    expect(parseWinPatterns(['blackout', 'sideways', null])).toEqual(['blackout']);
    expect(parseWinPatterns(['custom', {}])).toEqual(['row', 'column', 'diagonal']);
  });

  it('does not call a card whole with one unreadable square', () => {
    expect(parseWholeCard([...pool, null])).toBeNull();
    expect(parseWholeCard([])).toBeNull();
  });

  it('keeps only real grid positions, once each', () => {
    expect(parseMarks([3, 3, -1, 1.5, '4', null, 36, 5])).toEqual([3, 5]);
  });

  it('drops a color that is not hex', () => {
    expect(parseStyles({ cardBg: unprintable, squareBg: 'red, 0 0 0 99px blue', textColor: '#FFF', gridLine: '#12345' }))
      .toEqual({ textColor: '#FFF' });
  });

  it('drops bad legend entries and keeps the rest', () => {
    expect(parseStyles({ legend: [null, 5, {}, { gameTagId: 'x' }, { ...entry, logoUrl: 5 }] }).legend).toEqual([entry]);
    expect(parseStyles({ legend: 'no' })).toEqual({});
    expect(parseStyles([])).toEqual({});
  });
});

describe('the code that used to throw', () => {
  const oddItems = [null, { text: 5 }, { text: { a: 1 } }, ...pool];
  const oddStyles = { cardBg: unprintable, legend: [null, entry] };
  const row = { id: 'card', name: 'Odd', board_size: 5, free_space: true, shuffle_mode: 'full', items: oddItems, styles: oddStyles };
  const clean = parseCardRow(row as never) as unknown as typeof row;

  it('Saved Cards counts the squares it can read', async () => {
    supabase.rows = [row];
    const [card] = await loadSavedCards('me');
    expect(cardSplit(card).parts).toEqual([{ count: 24, label: 'Rocket League' }]);
  });

  it('the library opens the card', () => {
    expect(matchCardItems(clean.items as SquareItem[], [])).toHaveLength(24);
  });

  it('a logo reaches the card past an odd legend entry', async () => {
    supabase.rows = [row];
    await patchCardLegends(await loadSavedCards('me'), 'rl', 'logo.png');
    expect(supabase.updates).toEqual([{ styles: { legend: [{ ...entry, logoUrl: 'logo.png' }] } }]);
  });

  it('a round starts on the card with only its real items', () => {
    const setup = buildGameSetup(row, null, 'seed');
    expect(setup.items).toEqual(pool);
    expect(setup.cardStyles).toEqual({ legend: [entry] });
    expect(buildGameSetup({ ...row, items: {} }, null).items).toEqual([]);
  });

  it('a round starts when the room settings are odd', () => {
    for (const winPatterns of notLists) {
      expect(buildGameSetup(row, { winPatterns }, 'seed').winPatterns).toEqual(['row', 'column', 'diagonal']);
    }
  });

  it('the legend row draws a past card with odd squares', () => {
    expect(cardLegend([entry] as never, parseSquares([null, ...pool])).map((g) => g.name)).toEqual(['Rocket League']);
  });

  const player = (player_id: string, card_data: unknown, marks: unknown) =>
    ({ player_id, card_data, marks, won: false, finish_position: null, players: null, games: null }) as unknown as GamePlayerRow;

  it("the board takes in a friend's odd row", () => {
    useGameStore.setState({ gameId: 'g' });
    applyGamePlayers([player('a', {}, 5), player('b', [null, { text: 'ok' }], [1, 'x'])], 'g', 'me');
    const { others } = useGameStore.getState();
    expect(others.a).toMatchObject({ card: [], marks: [] });
    expect(others.b).toMatchObject({ card: [{}, { text: 'ok' }], marks: [1] });
    expect(gamesOnCards(Object.values(others).map((o) => o.card))).toEqual([]);
  });

  it('my card on screen is kept when a reread of it is unreadable, and replaced when it is good', () => {
    useGameStore.setState({ gameId: 'g', myCard: dealt });
    applyGamePlayers([player('me', Array(25).fill(null), [])], 'g', 'me', { includeMyCard: true });
    expect(useGameStore.getState().myCard).toEqual(dealt);
    const swapped = dealt.map((square, i) => (i === 0 ? { text: 'New' } : square));
    applyGamePlayers([player('me', swapped, [])], 'g', 'me', { includeMyCard: true });
    expect(useGameStore.getState().myCard).toEqual(swapped);
  });

  it('a round-started message with odd squares still deals a full card', async () => {
    const message = {
      gameId: 'g2', seed: 'seed', roundNumber: 1, callList: {}, templateItems: [null, ...pool],
      boardSize: 5, freeSpace: true, shuffleMode: 'full', winPatterns: 'row', cardStyles: oddStyles,
    } as unknown as GameStartedPayload;
    const offline = { from: () => ({ upsert: async () => ({ error: null }), select: () => ({ eq: async () => ({ data: [], error: null }) }) }) };
    await enterRound(offline as never, message, 'me');
    const { myCard, cardStyles, templateItems, callList, winPatterns } = useGameStore.getState();
    expect(parseWholeCard(myCard)).toHaveLength(25);
    expect(cardStyles).toEqual({ legend: [entry] });
    // Positions hold, so the call list still points at the right item.
    expect(templateItems[1]).toEqual(pool[0]);
    expect(callList).toEqual(generateCallList(25, 'seed'));
    expect(winPatterns).toEqual(['row', 'column', 'diagonal']);
  });
});
