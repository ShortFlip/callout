'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { usePlayer } from '@/hooks/usePlayer';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { RetryButton } from '@/components/layout/LoadError';
import { loadCoPlayerRecords } from '@/lib/game/co-players';
import { buildLeaderboard, type LeaderboardRow } from '@/lib/game/stats';
import { retryRead } from '@/lib/utils/retry';

// The crew is three to five people; anyone past this is on the leaderboard.
const MAX_SHOWN = 5;

/** Everyone's all-time wins as a picture and a number. Opens the leaderboard. */
export function WinTally() {
  const { player } = usePlayer();
  const [rows, setRows] = useState<LeaderboardRow[] | null | 'failed'>(null);

  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!player) return;
    try {
      const records = await retryRead(() => loadCoPlayerRecords(player.id));
      if (isCurrent()) setRows(buildLeaderboard(records));
    } catch (error: unknown) {
      // Said, not hidden: an empty corner would read as "nobody has won yet".
      console.error('Failed to load the win tally:', error);
      if (isCurrent()) setRows('failed');
    }
  }, [player]);

  useEffect(() => {
    if (!player) return;
    let cancelled = false;
    // load() only sets state after its read resolves, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(() => !cancelled);
    return () => { cancelled = true; };
  }, [player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (rows === 'failed') {
    return (
      <div role="alert" className="flex items-center gap-3">
        <span>Couldn&apos;t Load Wins</span>
        <RetryButton onRetry={() => load()} />
      </div>
    );
  }
  // Nothing until the read lands, and nothing before the first round anyone finished.
  if (!rows || rows.length === 0) return <span />;

  return (
    <Link
      href="/leaderboard"
      aria-label="All-Time Wins"
      className="flex items-center gap-5 rounded-md outline-none transition-opacity duration-150 hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Trophy className="size-[1.375rem] shrink-0" />
      {rows.slice(0, MAX_SHOWN).map((row) => (
        <span key={row.playerId} title={row.displayName} className="flex items-center gap-2.5">
          <PlayerAvatar playerId={row.playerId} displayName={row.displayName} avatarUrl={row.avatarUrl} size="sm" />
          <b className="text-[1.75rem] leading-none font-semibold text-foreground tabular-nums">{row.wins}</b>
        </span>
      ))}
    </Link>
  );
}
