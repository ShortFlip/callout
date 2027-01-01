import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/supabase/types';
import type { GameStartedPayload } from '@/types/game';
import { parseCallList } from '@/lib/card-data';
import { buildGameSetup, type GameSetup, type TemplateLike } from './game-setup';

/** Postgres unique_violation: this room already has a round with that number. */
const UNIQUE_VIOLATION = '23505';

/**
 * The game_started payload for a games row. The row's own call list and start
 * time win; an unreadable list falls back to the one dealt from the same seed.
 */
function roundPayload(game: Tables<'games'>, setup: GameSetup): Required<GameStartedPayload> {
  return {
    gameId: game.id,
    seed: setup.seed,
    roundNumber: game.round_number,
    callList: parseCallList(game.call_list) ?? setup.callList,
    templateItems: setup.items,
    boardSize: setup.boardSize,
    freeSpace: setup.freeSpace,
    shuffleMode: setup.shuffleMode,
    winPatterns: setup.winPatterns,
    gameMode: setup.gameMode,
    cardStyles: setup.cardStyles,
    // The DB's start time, so bingo times match what a refreshed tab restores.
    startedAt: game.started_at,
  };
}

/**
 * Insert a round's games row and build the game_started payload for it.
 * Shared by Start Game (round 1) and New Round (next number from the DB) so
 * the row and the broadcast can never drift apart between the two. Everything
 * around it differs on purpose and stays with each caller: closing out the
 * last round, when the room flips to 'playing', and how failures are shown.
 *
 * Throws on a failed insert.
 */
export async function createRound(
  supabase: SupabaseClient<Database>,
  roomId: string,
  roundNumber: number,
  setup: GameSetup,
): Promise<Required<GameStartedPayload>> {
  const { data: game, error } = await supabase
    .from('games')
    .insert({
      room_id: roomId,
      round_number: roundNumber,
      call_list: setup.callList,
      calls_made: 0,
      seed: setup.seed,
      status: 'active',
    })
    .select()
    .single();
  if (error || !game) throw error ?? new Error('Failed to create game');

  return roundPayload(game, setup);
}

/**
 * Start Game's round 1, or the one an earlier press already made. Start is two
 * writes (the round, then the room's status), so a failure between them left a
 * round 1 behind, and every "Try again" hit the unique (room_id, round_number)
 * constraint: the room could never start (audit 2026-12-24).
 *
 * Throws on a failed read or insert.
 */
export async function startFirstRound(
  supabase: SupabaseClient<Database>,
  roomId: string,
  template: TemplateLike,
  roomSettings: unknown,
): Promise<Required<GameStartedPayload>> {
  const existing = await readFirstRound(supabase, roomId);
  // The row's seed, so the cards match any tab that already loaded this round.
  if (existing) return roundPayload(existing, buildGameSetup(template, roomSettings, existing.seed));
  try {
    return await createRound(supabase, roomId, 1, buildGameSetup(template, roomSettings));
  } catch (err) {
    // Made between the read and the insert (the host's other tab): use that one.
    if ((err as { code?: string } | null)?.code !== UNIQUE_VIOLATION) throw err;
    const raced = await readFirstRound(supabase, roomId);
    if (!raced) throw err;
    return roundPayload(raced, buildGameSetup(template, roomSettings, raced.seed));
  }
}

async function readFirstRound(supabase: SupabaseClient<Database>, roomId: string): Promise<Tables<'games'> | null> {
  const { data, error } = await supabase
    .from('games')
    .select('*')
    .eq('room_id', roomId)
    .eq('round_number', 1)
    .maybeSingle();
  if (error) throw error;
  return data;
}
