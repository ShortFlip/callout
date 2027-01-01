import { toast } from 'sonner';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';
import type { GameStartedPayload } from '@/types/game';
import { useGameStore } from '@/stores/gameStore';
import { withRetry } from '@/lib/utils/retry';
import { generateCallList } from './call-list';
import { generateCard } from './shuffle';
import { loadGamePlayers } from './game-players';
import { ensureOwnRow } from './own-row';
import { parseCallList, parseSquares, parseStyles, parseWinPatterns } from '@/lib/card-data';

/**
 * Put this tab on a newly started round: the store, my card, then my row.
 *
 * Called by the game_started broadcast, and directly by the host's own tab as
 * it starts a round. The host used to wait for its own broadcast to come back,
 * so New Round while reconnecting looked like it did nothing and a second click
 * made another round (audit 2026-12-24). The echo is then a no-op.
 *
 * The board shows as soon as this is called; the promise only covers the saves.
 */
export async function enterRound(
  supabase: SupabaseClient<Database>,
  message: GameStartedPayload,
  playerId: string,
): Promise<void> {
  // A live message is JSON like any row. Squares keep their positions, so the
  // call list still points at the right ones.
  const templateItems = parseSquares(message.templateItems);
  const payload: GameStartedPayload = {
    ...message,
    templateItems,
    callList: parseCallList(message.callList) ?? generateCallList(templateItems.length, message.seed),
    winPatterns: parseWinPatterns(message.winPatterns),
    cardStyles: parseStyles(message.cardStyles),
  };
  const { gameId, roundNumber, initGame, setMyCard } = useGameStore.getState();
  // Already on this round: the host's own echo, a DB bootstrap that beat the
  // broadcast, or a queued copy. Re-initialising would wipe our marks.
  if (gameId === payload.gameId) return;
  // A start that waited out its sender's drop while a stand-in moved the night
  // on. Following it would pull everyone off the live round and leave empty
  // boards to be saved over the old one.
  if (gameId && payload.roundNumber < roundNumber) return;
  // False once the round moves on, or the room is left (which empties the store).
  const stillHere = () => useGameStore.getState().gameId === payload.gameId;

  initGame(payload);
  // Generate this player's card from the shared seed + their unique ID
  const card = generateCard(
    payload.templateItems,
    payload.seed,
    playerId,
    payload.boardSize,
    payload.shuffleMode,
    payload.freeSpace,
  );
  setMyCard(card);

  // Persist this player's game_players record: it is what a refresh restores
  // the board from and what other tabs replay the win from. Insert-only
  // (ensureOwnRow), so an existing row's marks and win survive a rejoin or a
  // replayed broadcast. Retried on the shared backoff, because one lost create
  // used to strand every later write.
  const created = await withRetry<null>(async () => {
    if (!stillHere()) return { ok: true, value: null };
    return (await ensureOwnRow(supabase, { gameId: payload.gameId, playerId }, card))
      ? { ok: true, value: null }
      : { ok: false };
  });
  if (!created.ok) {
    // Generic copy, never raw DB error text. The marks save also recreates the
    // row, so this is not the last word.
    toast.error('Your card could not be saved. Stats may be missing.');
  }
  if (!stillHere()) return;
  // Read everyone else's rows only after our own row exists, so the other
  // clients' matching fetches can see us too.
  await loadGamePlayers(supabase, payload.gameId, playerId);
}
