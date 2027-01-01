import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';
import type { GameStartedPayload } from '@/types/game';
import { useGameStore } from '@/stores/gameStore';
import { enterRound } from '../enter-round';

vi.mock('../own-row', () => ({ ensureOwnRow: vi.fn(async () => true) }));
vi.mock('../game-players', () => ({ loadGamePlayers: vi.fn(async () => {}) }));

const supabase = {} as SupabaseClient<Database>;
const round = (roundNumber: number): GameStartedPayload => ({
  gameId: `g${roundNumber}`,
  seed: 's',
  roundNumber,
  callList: [],
  templateItems: Array.from({ length: 9 }, (_, i) => ({ text: `Item ${i}` })),
  boardSize: 3,
  freeSpace: false,
  shuffleMode: 'full',
  winPatterns: ['row'],
});

describe('enterRound', () => {
  beforeEach(() => useGameStore.getState().resetGame());

  it('follows a newer round', async () => {
    await enterRound(supabase, round(1), 'me');
    await enterRound(supabase, round(2), 'me');
    expect(useGameStore.getState().gameId).toBe('g2');
  });

  it('ignores a late start for an older round, marks and all', async () => {
    await enterRound(supabase, round(3), 'me');
    useGameStore.getState().setMyMarks([4]);
    await enterRound(supabase, round(2), 'me');
    expect(useGameStore.getState().gameId).toBe('g3');
    expect(useGameStore.getState().myMarks).toEqual([4]);
  });
});
