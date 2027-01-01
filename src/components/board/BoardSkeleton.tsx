'use client';

import { cn } from '@/lib/utils';

interface BoardSkeletonProps {
  /** Squares per side. Falls back to 5 when the template has not been read. */
  boardSize?: number;
  className?: string;
}

/** Per-diagonal delay of the breath, so it travels corner to corner. */
const WAVE_STEP_MS = 90;

/**
 * An N×N outline of the board while the card is on its way (DESIGN.md's
 * Loading state: "Skeleton of the board shape, not a spinner"). It is the real
 * board's markup with nothing in it, so the squares do not move when they fill.
 */
export function BoardSkeleton({ boardSize = 5, className }: BoardSkeletonProps) {
  return (
    <div
      aria-hidden
      className={cn('board', className)}
      style={{ gridTemplateColumns: `repeat(${boardSize}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: boardSize * boardSize }, (_, i) => (
        <div
          key={i}
          className="square sk-square"
          style={{ animationDelay: `${(Math.floor(i / boardSize) + (i % boardSize)) * WAVE_STEP_MS}ms` }}
        />
      ))}
    </div>
  );
}
