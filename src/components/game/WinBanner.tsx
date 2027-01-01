'use client';

import { Trophy } from 'lucide-react';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { WinConfetti } from './WinConfetti';
import { cn } from '@/lib/utils';
import type { GameWinner } from '@/stores/gameStore';

interface WinBannerProps {
  /** In the order they finished; the first one is the headline. */
  winners: GameWinner[];
  /** How the first winner's line reads: `Column 2`, `Diagonal`, `Blackout`. */
  patternLabel: string;
  currentPlayerId: string;
  /** The first winner's picture. */
  avatarUrl: string | null;
}

/**
 * The one loud moment in the app.
 *
 * It is a band between the header and the boards, never an overlay: the round
 * is still live and the board underneath has to stay markable so second place
 * can still happen (DESIGN.md: "Never cover my board with a modal I have to
 * dismiss while the round is still live").
 */
export function WinBanner({ winners, patternLabel, currentPlayerId, avatarUrl }: WinBannerProps) {
  const [first, second] = winners;
  if (!first) return null;
  const mine = first.playerId === currentPlayerId;
  const title = mine ? 'You Got Bingo!' : `${first.displayName} Got Bingo!`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'win-banner-enter relative -mx-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-8 overflow-hidden px-10 text-ink',
        mine ? 'bg-primary' : 'is-theirs bg-theirs',
      )}
    >
      {/* Keyed by the count, so second place gets its own fall. */}
      <WinConfetti key={winners.length} />
      <PlayerAvatar
        playerId={first.playerId}
        displayName={first.displayName}
        avatarUrl={avatarUrl}
        className={cn('relative size-20 bg-ink text-3xl', mine ? 'text-primary' : 'text-theirs')}
      />
      <h1
        data-clear
        title={title}
        className={cn(
          'relative max-w-[62vw] truncate leading-[1.1] font-semibold',
          mine ? 'text-[5.5rem]' : title.length > 18 ? 'text-[3rem]' : 'text-[4.75rem]',
        )}
      >
        {title}
      </h1>
      <div className="relative flex min-w-0 items-center gap-4 justify-self-end text-right">
        <div data-clear className="min-w-0">
          <b className="block truncate text-[1.75rem] leading-tight font-semibold">{patternLabel}</b>
          <span className="block truncate">
            {!second ? 'Second Is Still Open'
              : second.playerId === currentPlayerId ? 'You Took Second'
              : `${second.displayName} Took Second`}
          </span>
        </div>
        <Trophy className="size-16 shrink-0" />
      </div>
    </div>
  );
}
