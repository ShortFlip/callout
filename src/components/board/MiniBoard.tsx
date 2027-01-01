'use client';

import { cn } from '@/lib/utils';
import type { SquareItem } from '@/types/card';

interface MiniBoardProps {
  /** The player's card. Only its FREE flag matters here. */
  card: SquareItem[];
  marks: number[];
  boardSize: number;
  /** False while the board has not been read yet: nothing is lit, not even FREE. */
  freeSpace: boolean;
  /** The line that won, drawn full while the other marks step back. */
  winLine?: number[];
  className?: string;
}

/**
 * Someone else's whole board at a glance, with no words on it: the rail's job
 * is "who is close", answered in the second someone looks over.
 */
export function MiniBoard({ card, marks, boardSize, freeSpace, winLine, className }: MiniBoardProps) {
  const marked = new Set(marks);
  const line = winLine && new Set(winLine);
  return (
    <div
      className={cn('board is-theirs shrink-0', line && 'is-won', className)}
      style={{ gridTemplateColumns: `repeat(${boardSize}, minmax(0, 1fr))` }}
      aria-hidden
    >
      {Array.from({ length: boardSize * boardSize }, (_, i) => (
        <div
          key={i}
          className={cn(
            'square',
            (marked.has(i) || (freeSpace && card[i]?.isFreeSpace === true)) && 'is-lit',
            line?.has(i) && 'is-line',
          )}
        />
      ))}
    </div>
  );
}
