'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePlayer } from '@/hooks/usePlayer';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { formatTime } from '@/lib/achievements';
import { cn } from '@/lib/utils';
import { BrandLink, MainNav, TopBar } from '@/components/layout/TopBar';
import { buildLeaderboard, type LeaderboardRow } from '@/lib/game/stats';
import { loadCoPlayerRecords } from '@/lib/game/co-players';
import { SkeletonRows } from '@/components/ui/skeleton-rows';
import { LoadError } from '@/components/layout/LoadError';
import { retryRead } from '@/lib/utils/retry';

export default function LeaderboardPage() {
  const { player } = usePlayer();
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // A failed read is its own state, never "No One on the Board Yet".
  const [loadFailed, setLoadFailed] = useState(false);

  // Also what Try Again re-runs, so it lives outside the effect.
  const load = useCallback(async (myId: string) => {
    try {
      // Only won rounds count (isScoredRound inside buildLeaderboard), so
      // this board and the profile stats card can never disagree.
      setRows(buildLeaderboard(await retryRead(() => loadCoPlayerRecords(myId))));
      setLoadFailed(false);
    } catch (error) {
      console.error(error);
      setLoadFailed(true);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!player) return;
    // load() only sets state after its read resolves, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(player.id);
  }, [player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const mostGames = Math.max(0, ...rows.map((row) => row.games));
  return (
    <main className="fit-screen grid h-screen grid-rows-[3rem_5rem_minmax(0,1fr)_2rem] gap-4 overflow-hidden px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground">
      <TopBar left={<BrandLink />} right={<MainNav />} />
      <h1 className="self-center text-[3.25rem] leading-none font-semibold text-foreground">Leaderboard</h1>

      {isLoading ? (
        <SkeletonRows count={4} label="Loading the leaderboard" className="space-y-5" rowClassName="h-24" />
      ) : loadFailed ? (
        <LoadError title="Couldn't Load The Leaderboard" onRetry={() => load(player!.id)} className="w-96 place-self-center" />
      ) : rows.length === 0 ? (
        <div className="grid justify-items-center gap-3 self-center text-center">
          <p className="text-[1.75rem] font-semibold text-foreground">No One On The Board Yet</p>
          <p>Win a round with your friends and it shows up here.</p>
        </div>
      ) : (
        <ol className="grid min-h-0 content-start gap-5 overflow-y-auto">
          {rows.map((row, i) => (
            <li key={row.playerId} className="grid grid-cols-[2rem_15rem_minmax(0,1fr)_5rem_6rem_7.5rem] items-center gap-4">
              <span className="text-4xl font-semibold tabular-nums">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-4">
                <PlayerAvatar playerId={row.playerId} displayName={row.displayName} avatarUrl={row.avatarUrl} size="lg" className="text-xl" />
                <b title={row.displayName} className="truncate pb-1 text-[1.75rem] font-semibold text-foreground">{row.displayName}</b>
              </span>
              <GameStrip row={row} mostGames={mostGames} mine={row.playerId === player?.id} />
              <Figure value={row.wins} label={row.wins === 1 ? 'Win' : 'Wins'} />
              <Figure value={`${row.winRate}%`} label="Win Rate" />
              <Figure value={formatTime(row.bestTimeMs)} label="Best Time" small />
            </li>
          ))}
        </ol>
      )}

      {rows.length > 0 && !loadFailed && (
        <p className="self-end">Each square is a game and filled means a win. Unfinished rounds don&apos;t count.</p>
      )}
    </main>
  );
}

/** Past this many games the squares are too thin to tell apart, so they run together as one bar. */
const MAX_SQUARES = 40;

/**
 * One square a game, wins filled first. Every row uses the same scale, set by
 * whoever has played most, so a longer strip always means more games.
 */
function GameStrip({ row, mostGames, mine }: { row: LeaderboardRow; mostGames: number; mine: boolean }) {
  const label = `${row.wins} ${row.wins === 1 ? 'win' : 'wins'} in ${row.games} ${row.games === 1 ? 'game' : 'games'}`;
  const fill = mine ? 'bg-primary' : 'bg-theirs';
  return (
    <div
      role="img"
      aria-label={label}
      title={label}
      className={cn('flex h-24 overflow-hidden rounded-[0.625rem]', mostGames <= MAX_SQUARES && 'gap-0.5')}
      style={{ width: `min(${row.games * 5.5}rem, ${(row.games / mostGames) * 100}%)` }}
    >
      {mostGames <= MAX_SQUARES ? (
        Array.from({ length: row.games }, (_, game) => (
          <i key={game} className={cn('min-w-0 flex-1', game < row.wins ? fill : 'bg-card')} />
        ))
      ) : (
        <>
          <i className={fill} style={{ width: `${(row.wins / row.games) * 100}%` }} />
          <i className="flex-1 bg-card" />
        </>
      )}
    </div>
  );
}

function Figure({ value, label, small = false }: { value: string | number; label: string; small?: boolean }) {
  return (
    <span className="grid gap-2 text-right whitespace-nowrap">
      <b className={cn('font-semibold text-foreground tabular-nums', small ? 'text-[1.75rem] leading-9' : 'text-4xl leading-9')}>{value}</b>
      <span>{label}</span>
    </span>
  );
}
