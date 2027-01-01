import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';
import { startFirstRound } from '../create-round';

type GameRow = Record<string, unknown> & { room_id: string; round_number: number };

/** The two shapes startFirstRound uses, with the live unique (room_id, round_number) constraint. */
function fakeSupabase(games: GameRow[], { hideFirstRead = false } = {}) {
  let hidden = hideFirstRead;
  const client = {
    from: () => ({
      select: () => ({
        eq: (_: string, roomId: string) => ({
          eq: (__: string, round: number) => ({
            maybeSingle: async () => {
              const wasHidden = hidden;
              hidden = false;
              const hit = games.find((g) => g.room_id === roomId && g.round_number === round);
              return { data: wasHidden ? null : hit ?? null, error: null };
            },
          }),
        }),
      }),
      insert: (row: GameRow) => ({
        select: () => ({
          single: async () => {
            if (games.some((g) => g.room_id === row.room_id && g.round_number === row.round_number)) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
            const saved = { ...row, id: `g${games.length + 1}`, started_at: '2026-12-24T20:00:00Z' };
            games.push(saved);
            return { data: saved, error: null };
          },
        }),
      }),
    }),
  };
  return client as unknown as SupabaseClient<Database>;
}

const template = {
  items: Array.from({ length: 24 }, (_, i) => ({ text: `Item ${i}` })),
  board_size: 5,
  free_space: true,
  shuffle_mode: 'full',
  styles: {},
};

describe('startFirstRound', () => {
  it('reuses the round a half-finished Start left behind', async () => {
    const games: GameRow[] = [];
    const first = await startFirstRound(fakeSupabase(games), 'room', template, null);
    const again = await startFirstRound(fakeSupabase(games), 'room', template, null);
    expect(games).toHaveLength(1);
    // Same round and same seed, so every card already dealt still matches.
    expect(again).toEqual(first);
  });

  it('deals the same call order again when the saved one is unreadable', async () => {
    const games: GameRow[] = [];
    const first = await startFirstRound(fakeSupabase(games), 'room', template, null);
    games[0].call_list = {};
    const again = await startFirstRound(fakeSupabase(games), 'room', template, null);
    expect(again).toEqual(first);
  });

  it('uses the round another tab made between the read and the insert', async () => {
    const games: GameRow[] = [];
    const first = await startFirstRound(fakeSupabase(games), 'room', template, null);
    const raced = await startFirstRound(fakeSupabase(games, { hideFirstRead: true }), 'room', template, null);
    expect(raced).toEqual(first);
    expect(games).toHaveLength(1);
  });
});
