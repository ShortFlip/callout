'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { loadMyRoomIds } from '@/lib/game/co-players';
import { freeIndexOf, winCells } from '@/lib/game/win-detection';
import { readAllPagesIn } from '@/lib/supabase/paging';
import { usePlayer } from '@/hooks/usePlayer';
import { BingoBoard } from '@/components/board/BingoBoard';
import { BoardLegend } from '@/components/board/BoardLegend';
import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { MiniBoard } from '@/components/board/MiniBoard';
import { BrandLink, MainNav, TopBar } from '@/components/layout/TopBar';
import { LoadError } from '@/components/layout/LoadError';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { SkeletonRows } from '@/components/ui/skeleton-rows';
import { cardLegend } from '@/lib/library/legend';
import { cn } from '@/lib/utils';
import { placeLabel } from '@/lib/game/place-label';
import type { SquareItem, CardStyles } from '@/types/card';
import { formatNightDate } from '@/lib/utils/night-date';
import { retryRead } from '@/lib/utils/retry';
import { parseMarks, parseSquares, parseStyles } from '@/lib/card-data';

/** One player's card in one round. */
interface RoundPlayer {
  rowId: string;
  playerId: string;
  displayName: string;
  avatarUrl: string | null;
  won: boolean;
  finishPosition: number | null;
  /** What they won with. Unknown for second place before the column existed. */
  winPattern: string | null;
  card: SquareItem[];
  marks: number[];
}

interface Round {
  gameId: string;
  roundNumber: number;
  status: string;
  players: RoundPlayer[];
}

/** A night is a room: every round played in it, in order. */
interface Night {
  roomId: string;
  title: string;
  boardSize: number;
  styles: CardStyles;
  date: string;
  rounds: Round[];
  winners: string[];
}

// The shape PostgREST hands back for the embedded game -> room -> template chain.
interface GameEmbed {
  id: string;
  round_number: number;
  status: string;
  win_pattern: string | null;
  started_at: string;
  room_id: string;
  rooms: {
    name: string | null;
    join_code: string;
    card_templates: {
      name: string;
      board_size: number;
      styles: unknown;
    } | null;
  } | null;
}

// Separated into its own component because useSearchParams() requires a Suspense boundary
function HistoryPageContent() {
  const { player, isLoading: playerLoading } = usePlayer();
  const searchParams = useSearchParams();
  // `?night=<room id>` comes from Game Over's Tonight's Results: open that night
  // straight away instead of making the player hunt for it.
  const linkedNightId = searchParams.get('night');
  const [nights, setNights] = useState<Night[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // A failed read is its own state, never "No Nights Yet" (2026-10-07 audit).
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(linkedNightId);

  // Also what Try Again re-runs, so it lives outside the effect.
  const load = useCallback(async (myId: string) => {
    const supabase = createClient();

    // 1. Which rooms have I played in? A room is a night.
    let roomIds: string[];
    try {
      roomIds = await retryRead(() => loadMyRoomIds(supabase, myId));
    } catch (mineError) {
      console.error(mineError); setLoadFailed(true); setIsLoading(false); return;
    }

    if (roomIds.length === 0) { setNights([]); setLoadFailed(false); setIsLoading(false); return; }

    // 2. Every row from every round of those rooms — mine and everyone
    //    else's, paged past the 1,000-row cap. `!inner` is what makes the
    //    room filter apply to the parent row instead of merely nulling the embed.
    let rows;
    try {
      rows = await retryRead(() => readAllPagesIn(roomIds, (ids, from, to) =>
        supabase
          .from('game_players')
          .select(`
            id, player_id, marks, card_data, won, finish_position, win_pattern,
            games!inner (
              id, round_number, status, win_pattern, started_at, room_id,
              rooms!games_room_id_fkey (
                name, join_code,
                card_templates!rooms_template_id_fkey (
                  name, board_size, styles
                )
              )
            ),
            players!game_players_player_id_fkey ( id, display_name, avatar_url )
          `)
          .in('games.room_id', ids)
          .order('id', { ascending: true })
          .range(from, to),
      ));
    } catch (error) {
      console.error(error); setLoadFailed(true); setIsLoading(false); return;
    }

    const byRoom = new Map<string, Night>();
    const roundsByGame = new Map<string, Round>();

    rows.forEach((row) => {
      const game = row.games as unknown as GameEmbed | null;
      const p = row.players as unknown as
        { id: string; display_name: string; avatar_url: string | null } | null;
      if (!game || !p) return;

      const template = game.rooms?.card_templates ?? null;
      const card = parseSquares(row.card_data);
      const markIndices = parseMarks(row.marks);

      let night = byRoom.get(game.room_id);
      if (!night) {
        night = {
          roomId: game.room_id,
          // Nights hosted since 2027 have no name of their own, so the card names them.
          title: game.rooms?.name || template?.name || game.rooms?.join_code || 'Game Night',
          boardSize: template?.board_size ?? 5,
          styles: parseStyles(template?.styles),
          date: game.started_at,
          rounds: [],
          winners: [],
        };
        byRoom.set(game.room_id, night);
      }

      // A night is dated by its first round, not by whichever row arrived first.
      if (game.started_at && game.started_at < night.date) night.date = game.started_at;

      if (row.won && game.status !== 'cancelled' && !night.winners.includes(p.display_name)) {
        night.winners.push(p.display_name);
      }

      let round = roundsByGame.get(game.id);
      if (!round) {
        round = {
          gameId: game.id,
          roundNumber: game.round_number,
          status: game.status,
          players: [],
        };
        roundsByGame.set(game.id, round);
        night.rounds.push(round);
      }

      round.players.push({
        rowId: row.id,
        playerId: p.id,
        displayName: p.display_name,
        avatarUrl: p.avatar_url,
        won: row.won,
        finishPosition: row.finish_position,
        winPattern: row.win_pattern ?? ((row.finish_position ?? 1) === 1 ? game.win_pattern : null),
        card,
        marks: markIndices,
      });
    });

    const list = [...byRoom.values()];
    list.forEach((night) => {
      night.rounds.sort((a, b) => a.roundNumber - b.roundNumber);
      // Winners first, then me, then everyone else alphabetically — the eye should
      // go to the result, not to whatever order the query returned.
      night.rounds.forEach((r) =>
        r.players.sort((a, b) => {
          if (a.won !== b.won) return a.won ? -1 : 1;
          if (a.won && b.won) return (a.finishPosition ?? 9) - (b.finishPosition ?? 9);
          if (a.playerId === myId || b.playerId === myId) return a.playerId === myId ? -1 : 1;
          return a.displayName.localeCompare(b.displayName);
        }),
      );
    });
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    setNights(list);
    setLoadFailed(false);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!player) return;
    // load() only sets state after its read resolves, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(player.id);
  }, [player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The open night: the one a `?night=` link names, else the newest. A stale
  // link (a night not in my list) falls back to the newest rather than nothing.
  const selected = nights.find((n) => n.roomId === selectedId) ?? nights[0] ?? null;

  const loading = playerLoading || isLoading;
  return (
    <main className={PAGE}>
      <TopBar left={<BrandLink />} right={<MainNav />} />

      <section aria-label="Nights" className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-7">
        <h1 className="text-[1.75rem] font-semibold text-foreground">History</h1>
        {loading ? (
          <SkeletonRows count={5} label="Loading your nights" className="space-y-7" rowClassName="h-[4.25rem]" />
        ) : nights.length > 0 && (
          <ul className="grid min-h-0 content-start gap-7 overflow-y-auto">
            {nights.map((night) => (
              <NightButton
                key={night.roomId}
                night={night}
                isSelected={selected?.roomId === night.roomId}
                onSelect={() => setSelectedId(night.roomId)}
              />
            ))}
          </ul>
        )}
      </section>

      {loading ? (
        <div className="board-space h-full" aria-hidden><BoardSkeleton className="board-fit" /></div>
      ) : loadFailed ? (
        <LoadError title="Couldn't Load Your Nights" onRetry={() => load(player!.id)} className="w-96 place-self-center" />
      ) : !selected ? (
        <div className="grid justify-items-center gap-3 self-center text-center">
          <p className="text-[1.75rem] font-semibold text-foreground">No Nights Yet</p>
          <p>Your game nights show up here after the first one.</p>
        </div>
      ) : (
        // Keyed by night, so every night opens on its first round and my card.
        <NightDetail key={selected.roomId} night={selected} myId={player!.id} />
      )}
    </main>
  );
}

/**
 * Nights, the open card, and who played. The card is the only column that
 * grows; everything beside it takes 41.5rem, which NightDetail subtracts.
 */
const PAGE =
  'fit-screen grid h-screen grid-cols-[15.5rem_minmax(0,1fr)_16rem] grid-rows-[3rem_minmax(0,1fr)] gap-x-10 gap-y-6 overflow-hidden px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground *:first:col-span-full';

export default function HistoryPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <HistoryPageContent />
    </Suspense>
  );
}

/** "Dan Won", "Jess, Dan And Ryann Won", or that nobody did. */
function nightOutcome(night: Night): string {
  const names = night.winners;
  if (names.length > 0) return `${[names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' And ')} Won`;
  return night.rounds.some((round) => round.status === 'active') ? 'No Winner Yet' : 'No Winner';
}

function NightButton({ night, isSelected, onSelect }: { night: Night; isSelected: boolean; onSelect: () => void }) {
  return (
    <li data-night={night.roomId}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? 'true' : undefined}
        className="group grid w-full cursor-pointer gap-1.5 rounded-md text-left outline-none active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <b
          title={night.title}
          className={cn('truncate pb-0.5 text-[1.375rem] font-semibold transition-colors duration-150 group-hover:text-foreground', isSelected && 'text-foreground')}
        >
          {night.title}
        </b>
        <span>{night.date && formatNightDate(night.date)}</span>
        <span className={cn(isSelected && 'text-primary')}>{nightOutcome(night)}</span>
      </button>
    </li>
  );
}

const firstPlace = (round: Round) =>
  round.status === 'cancelled' ? undefined : round.players.find((p) => p.won && (p.finishPosition ?? 1) === 1);

/** Who won the round, or why nobody did. */
function roundOutcome(round: Round): string {
  if (round.status === 'cancelled') return 'No Winner';
  const first = firstPlace(round);
  return first ? `${first.displayName} Won` : 'Unfinished';
}

function NightDetail({ night, myId }: { night: Night; myId: string }) {
  const [roundIndex, setRoundIndex] = useState(0);
  const [shownId, setShownId] = useState(myId);
  const round = night.rounds[roundIndex] ?? night.rounds[0];
  // A friend who sat this round out has no card in it, so mine stands in.
  const shown = round.players.find((p) => p.playerId === shownId) ?? round.players.find((p) => p.playerId === myId) ?? round.players[0];
  const games = cardLegend(night.styles.legend, shown.card);

  return (
    <>
      <section aria-label={`${shown.displayName}'s card`} className="grid min-h-0 grid-rows-[minmax(0,min(38.5rem,100vw-41.5rem))_1.5rem] content-start gap-4">
        <div className="board-space">
          <div className="board-fit">
            <BingoBoard
              items={shown.card}
              boardSize={night.boardSize}
              styles={night.styles}
              markedIndices={new Set(shown.marks)}
              winLine={lineOf(shown, round, night)}
              theirs={shown.playerId !== myId}
            />
          </div>
        </div>
        <BoardLegend games={games} className="justify-center" />
      </section>

      <section aria-label="Round" className="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-5">
        <div className="flex min-w-0 items-baseline justify-between gap-4">
          <h2 className="shrink-0 text-[1.75rem] font-semibold text-foreground">Round {round.roundNumber}</h2>
          <span className="truncate" title={roundOutcome(round)}>{roundOutcome(round)}</span>
        </div>

        {night.rounds.length > 1 ? (
          // One square a round, filled in the winner's color, the way the leaderboard counts games.
          <div role="group" aria-label="Rounds" className="flex flex-wrap gap-0.5 overflow-hidden rounded-lg">
            {night.rounds.map((r, i) => {
              const winner = firstPlace(r);
              return (
                <button
                  key={r.gameId}
                  type="button"
                  aria-label={`Round ${r.roundNumber}, ${roundOutcome(r)}`}
                  aria-pressed={i === roundIndex}
                  onClick={() => setRoundIndex(i)}
                  className={cn(
                    'size-10 cursor-pointer text-lg font-semibold tabular-nums outline-none transition-opacity duration-150 hover:opacity-80 focus-visible:shadow-[inset_0_0_0_2px_currentColor]',
                    !winner ? 'bg-card' : winner.playerId === myId ? 'bg-primary text-ink' : 'bg-theirs text-ink',
                    i === roundIndex && 'shadow-[inset_0_0_0_3px_currentColor]',
                  )}
                >
                  {r.roundNumber}
                </button>
              );
            })}
          </div>
        ) : <span />}

        <ul className="grid min-h-0 content-start gap-4 overflow-y-auto">
          {round.players.map((p) => {
            const line = lineOf(p, round, night);
            return (
            <li key={p.rowId}>
              <button
                type="button"
                aria-pressed={p === shown}
                aria-label={`Show ${p.displayName}'s card`}
                onClick={() => setShownId(p.playerId)}
                className="group flex w-full min-w-0 cursor-pointer items-center gap-4 rounded-lg text-left outline-none active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <MiniBoard
                  card={p.card}
                  marks={p.marks}
                  boardSize={night.boardSize}
                  freeSpace
                  winLine={line && [...line]}
                  mine={p.playerId === myId}
                  className={round.players.length > 4 ? 'w-20' : 'w-[6.5rem]'}
                />
                <span className="grid min-w-0 gap-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <PlayerAvatar playerId={p.playerId} displayName={p.displayName} avatarUrl={p.avatarUrl} size="xs" />
                    <b
                      title={p.displayName}
                      className={cn('truncate pb-0.5 text-[1.375rem] font-semibold transition-colors duration-150 group-hover:text-foreground', p === shown && 'text-foreground')}
                    >
                      {p.displayName}
                    </b>
                  </span>
                  <span className="tabular-nums">
                    {p.marks.length}/{p.card.length}
                    {p.won && round.status !== 'cancelled' && `, ${placeLabel(p.finishPosition ?? 1)} Place`}
                  </span>
                </span>
              </button>
            </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

/** The line to light on a winning card. card_data has FREE flagged where it landed. */
function lineOf(p: RoundPlayer, round: Round, night: Night): Set<number> | undefined {
  if (!p.won || round.status === 'cancelled') return undefined;
  return winCells(new Set(p.marks), night.boardSize, freeIndexOf(p.card), p.winPattern ?? 'row');
}
