'use client';

import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { RetryButton } from '@/components/layout/LoadError';
import { BrandLink, TopBar } from '@/components/layout/TopBar';
import { GAME_COLUMNS, GAME_FRAME } from '@/lib/game/frame';
import { cn } from '@/lib/utils';

interface GameSkeletonProps {
  /** Known from the server-rendered room row, so it can show straight away. */
  joinCode: string;
  /** Squares per side; 5 until the template has been read. */
  boardSize?: number;
  /**
   * Set when the round could not be restored. The outline stays (the board
   * will land there) and a card over it says so, with Try Again re-running
   * the restore, instead of the skeleton pulsing forever.
   */
  onRetry?: () => Promise<void>;
}

/**
 * The game screen before the card is ready: a refresh mid-round, or the moment
 * between game_started and the card being generated. Same frame as GameView, so
 * the squares fill in where their outlines already were.
 */
export function GameSkeleton({ joinCode, boardSize = 5, onRetry }: GameSkeletonProps) {
  return (
    <main className={cn('fit-screen', GAME_FRAME.live)} role="status" aria-label="Loading your board">
      <TopBar left={<><BrandLink /><b className="text-[1.75rem] font-semibold text-foreground">{joinCode}</b></>} right={null} />
      <div className={GAME_COLUMNS.live}>
        <span />
        <div className="board-space relative h-full">
          <BoardSkeleton boardSize={boardSize} className="board-fit" />
          {onRetry && (
            <div className="absolute inset-0 grid place-items-center">
              <div role="alert" className="grid justify-items-center gap-3 rounded-[0.625rem] bg-background px-8 py-6 text-center">
                <p className="text-[1.75rem] leading-tight font-semibold text-foreground">Can&apos;t Load This Round</p>
                <p>Your marks are saved.</p>
                <RetryButton variant="default" onRetry={onRetry} />
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
