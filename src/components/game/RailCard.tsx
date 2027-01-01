'use client';

import { useMemo } from 'react';
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { placeLabel } from '@/lib/game/place-label';
import { MiniBoard } from '@/components/board/MiniBoard';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { bestLine, bestLineLabel, freeIndexOf, winCells } from '@/lib/game/win-detection';
import type { OtherPlayer } from '@/stores/gameStore';

interface RailCardProps {
  other: OtherPlayer;
  boardSize: number;
  freeSpace: boolean;
  /** Running the room now: a crown beside the name. */
  isHost: boolean;
  /** Their place this round and how they won it, once they have. */
  place: number | null;
  winPattern?: string;
  /** Words under the board instead of beside it, for the narrow column next to two full cards. */
  stacked: boolean;
}

/**
 * One other player: their whole board, their score, and how close they are,
 * all readable without clicking anything. The board's width is --seat, set by
 * the column so everyone always fits its height.
 */
export function RailCard({ other, boardSize, freeSpace, isHost, place, winPattern, stacked }: RailCardProps) {
  const { card, marks, synced } = other;
  const total = boardSize * boardSize;

  // An unsynced board gets no derived state at all, not even a free space:
  // that would be inventing information about someone else's game.
  const freeIndex = freeSpace ? freeIndexOf(card) : null;
  const line = useMemo(
    () => (synced ? bestLine(new Set(marks), boardSize, freeIndex) : null),
    [synced, marks, boardSize, freeIndex],
  );
  // "One away" is the only state worth a colour: it is the moment to look up.
  const oneAway = line?.remaining === 1;
  const status = !synced ? 'Waiting For Their Card'
    : place ? `${bestLineLabel(line)}, ${placeLabel(place)} Place`
    : bestLineLabel(line);

  const picture = (
    <PlayerAvatar playerId={other.playerId} displayName={other.displayName} avatarUrl={other.avatarUrl} className="size-7 text-[13px]" />
  );
  // Inside the name, so it wraps with it instead of being pushed off the edge.
  const crown = isHost && <Crown aria-label="Host" role="img" className="ml-1.5 inline size-4 align-baseline text-theirs" />;
  const name = (
    <b
      title={other.displayName}
      className={cn('min-w-0 text-[1.375rem] leading-[1.1] font-semibold text-foreground', stacked ? 'truncate pb-0.5' : 'line-clamp-2 pb-[0.15em] break-words')}
    >
      {other.displayName}{crown}
    </b>
  );
  return (
    <li className={cn('flex min-w-0', stacked ? 'flex-col gap-2' : 'items-center gap-3')}>
      <MiniBoard
        card={card}
        marks={synced ? marks : []}
        boardSize={boardSize}
        freeSpace={synced && freeSpace}
        winLine={place && synced ? [...winCells(new Set(marks), boardSize, freeIndex, winPattern ?? 'row')] : undefined}
        // An unread board is dimmed: "we don't know yet", not a false 0/25.
        className={cn('w-(--seat)', !synced && 'opacity-45')}
      />
      <div className={cn('grid min-w-0', stacked ? 'gap-1' : 'gap-2')}>
        {stacked ? (
          <span className="flex min-w-0 items-center gap-2">{picture}{name}</span>
        ) : (
          // Beside a board the column is about 100px. The name gets a line of
          // its own, and a second when it needs one.
          <>
            {name}
            <span className="flex items-center gap-2 tabular-nums">
              {picture}{synced && `${marks.length}/${total}`}
            </span>
          </>
        )}
        <span className={cn('text-[max(13px,0.9375rem)] text-balance', (oneAway || place) && 'font-semibold text-theirs')}>{status}</span>
      </div>
    </li>
  );
}
