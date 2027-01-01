'use client';

import { GameMark } from './GameMark';
import { cn } from '@/lib/utils';
import type { BoardGame } from '@/lib/library/legend';
import type { SquareItem } from '@/types/card';

interface BingoSquareProps {
  item: SquareItem;
  isMarked?: boolean;
  /** Traditional play: the host has called this one and it is not marked yet. */
  isCalled?: boolean;
  /** On the line that won. */
  isLine?: boolean;
  /** Absent draws a plain square with nothing to click. */
  onMark?: () => void;
  /** The card is being built: the click takes this square off it. */
  building?: boolean;
  /** The square's game from the card's legend; null or absent draws it without a symbol. */
  game?: BoardGame | null;
  /** Just the game's symbol, for a card too small to hold words. */
  symbolOnly?: boolean;
}

/** Past this many letters the words step down a size so four lines still hold them. */
const LONG_TEXT = 32;

/**
 * One square: its game's symbol over its words, solid when marked.
 *
 * The words are sized by the square's own width (cqw: every cell is a
 * container) so any board size keeps the same proportions. 11px is the floor
 * of the one place the app goes under 13 (DESIGN.md, type scale).
 */
export function BingoSquare({
  item,
  isMarked = false,
  isCalled = false,
  isLine = false,
  onMark,
  building = false,
  game = null,
  symbolOnly = false,
}: BingoSquareProps) {
  const isFree = item.isFreeSpace === true;
  const text = isFree ? 'Free' : (item.text ?? '');
  const className = cn(
    'square',
    isMarked && 'is-lit',
    isMarked && isFree && 'is-free',
    isCalled && !isMarked && 'is-called',
    isLine && 'is-line',
  );

  const face = symbolOnly ? (
    game && <Symbol game={game} className="size-[42cqw]" />
  ) : (
    <span className="grid max-w-full justify-items-center gap-[4cqw]">
      {game && <Symbol game={game} className="size-[clamp(12px,16cqw,1.25rem)]" />}
      <span
        className={cn(
          // The padding keeps Jost's g and y tails clear of the clamp's cut-off.
          'line-clamp-4 max-w-full pb-[0.15em] break-words',
          text.length > LONG_TEXT ? 'text-[clamp(11px,12cqw,0.9375rem)]' : 'text-[clamp(11px,15cqw,1.0625rem)]',
        )}
      >
        {text}
      </span>
    </span>
  );

  // FREE is never the player's to mark, so it is not a button anywhere.
  if (!onMark || isFree) return <div className={className}>{face}</div>;

  if (building) {
    return (
      <button type="button" onClick={onMark} aria-label={`Remove ${text} From Card`} className={cn(className, 'is-removable sq-marked')}>
        {face}
      </button>
    );
  }

  return (
    <button type="button" onClick={onMark} aria-pressed={isMarked} className={cn(className, isMarked && 'sq-marked')}>
      {face}
    </button>
  );
}

function Symbol({ game, className }: { game: BoardGame; className: string }) {
  return <GameMark icon={game.icon} logoUrl={game.logoUrl} className={cn('symbol', className)} />;
}
