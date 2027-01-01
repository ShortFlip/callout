'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { usePlayer } from '@/hooks/usePlayer';
import { useGameStore, type GameWinner, type OtherPlayer } from '@/stores/gameStore';
import { parseMarks, parseSquares, parseStyles } from '@/lib/card-data';
import { withStylePreset } from '@/lib/card-styles';
import { retryRead } from '@/lib/utils/retry';
import type { CardStyles } from '@/types/card';
import type { Room, WinPattern } from '@/types/game';

/** A round that is over, with everyone's card as it ended. */
export interface LastRound {
  roundNumber: number;
  boardSize: number;
  freeSpace: boolean;
  styles: CardStyles;
  /** In the order they finished. */
  winners: GameWinner[];
  /** Everyone who played it, me included. */
  players: OtherPlayer[];
}

interface TemplateEmbed {
  rooms: { card_templates: { board_size: number; free_space: boolean; styles: unknown } | null } | null;
}

/** The room's latest round from the database, or null when it never had one. Throws on a failed read. */
async function readLastRound(room: Room): Promise<LastRound | null> {
  const supabase = createClient();
  // Latest by started_at, same as restoreLatestRound: round_number is not
  // unique in older data.
  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(`
      id, round_number, win_pattern,
      rooms!games_room_id_fkey ( card_templates!rooms_template_id_fkey ( board_size, free_space, styles ) )
    `)
    .eq('room_id', room.id)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (gameError) throw gameError;
  if (!game) return null;

  const { data: rows, error: rowsError } = await supabase
    .from('game_players')
    .select(`
      player_id, card_data, marks, won, finish_position, win_pattern,
      players!game_players_player_id_fkey ( display_name, avatar_url )
    `)
    .eq('game_id', game.id);
  if (rowsError) throw rowsError;

  const template = (game as unknown as TemplateEmbed).rooms?.card_templates;
  const preset = (room.settings as { stylePreset?: string } | null)?.stylePreset;
  const nameOf = (row: (typeof rows)[number]) =>
    row.players as { display_name: string; avatar_url: string | null } | null;
  return {
    roundNumber: game.round_number,
    boardSize: template?.board_size ?? 5,
    freeSpace: template?.free_space ?? true,
    styles: withStylePreset(parseStyles(template?.styles), preset),
    winners: rows
      .filter((row) => row.won)
      .sort((a, b) => (a.finish_position ?? Infinity) - (b.finish_position ?? Infinity))
      .map((row) => ({
        playerId: row.player_id,
        displayName: nameOf(row)?.display_name ?? 'Player',
        // Rows saved before win_pattern existed have only the round's.
        pattern: ((row.win_pattern ?? game.win_pattern) as WinPattern | null) ?? 'row',
        finishPosition: row.finish_position ?? undefined,
      })),
    players: rows.map((row) => ({
      playerId: row.player_id,
      displayName: nameOf(row)?.display_name ?? 'Player',
      avatarUrl: nameOf(row)?.avatar_url ?? null,
      card: parseSquares(row.card_data),
      marks: parseMarks(row.marks),
      won: row.won,
      finishPosition: row.finish_position,
      synced: true,
    })),
  };
}

/**
 * The round a finished room ended on, for Game Over.
 *
 * A tab that played it still has it in the store, newest marks included. After
 * a refresh the store is empty, so it is read into local state and never into
 * the store: a gameId there on a room that is not playing makes RoomClient
 * refresh the page.
 */
export function useLastRound(room: Room): { round: LastRound | null; isLoading: boolean; failed: boolean; retry: () => Promise<void> } {
  const { player } = usePlayer();
  const store = useGameStore();
  const inStore = store.gameId !== null;
  const [read, setRead] = useState<{ round: LastRound | null } | 'failed' | null>(null);

  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    try {
      const round = await retryRead(() => readLastRound(room));
      if (isCurrent()) setRead({ round });
    } catch (error) {
      console.error('Failed to read the last round:', error);
      if (isCurrent()) setRead('failed');
    }
  }, [room]);

  useEffect(() => {
    if (inStore) return;
    let cancelled = false;
    // load() only sets state after its read resolves, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(() => !cancelled);
    return () => { cancelled = true; };
  }, [inStore, load]);

  const fromStore = useMemo<LastRound | null>(() => {
    if (!store.gameId || !player) return null;
    const myWin = store.winners.find((w) => w.playerId === player.id);
    return {
      roundNumber: store.roundNumber,
      boardSize: store.boardSize,
      freeSpace: store.freeSpace,
      styles: store.cardStyles,
      winners: store.winners,
      players: [
        ...(store.myCard.length > 0 ? [{
          playerId: player.id,
          displayName: player.display_name,
          avatarUrl: player.avatar_url,
          card: store.myCard,
          marks: store.myMarks,
          won: !!myWin,
          finishPosition: myWin?.finishPosition ?? null,
          synced: true,
        }] : []),
        ...Object.values(store.others).filter((other) => other.playerId !== player.id),
      ],
    };
  }, [store, player]);

  return {
    round: fromStore ?? (read && read !== 'failed' ? read.round : null),
    isLoading: !fromStore && read === null,
    failed: !fromStore && read === 'failed',
    retry: () => load(),
  };
}
