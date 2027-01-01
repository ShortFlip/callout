'use client';

import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { BingoSquare } from './BingoSquare';
import { squareGame } from '@/lib/library/legend';
import type { SquareItem, CardStyles } from '@/types/card';

interface BingoBoardProps {
  items: SquareItem[];
  boardSize: number;
  styles?: CardStyles;
  /** Marked squares, by grid index. Passing it also lights FREE; a card not in play passes nothing. */
  markedIndices?: Set<number>;
  /** Traditional play: squares the host has called. */
  calledIndices?: Set<number>;
  /** The winning line. Passing it draws the card as won. */
  winLine?: Set<number>;
  /** Absent draws the card to look at, not to play. */
  onMarkSquare?: (gridIndex: number) => void;
  /** The card is being built: a click takes a square off, and an empty one is nothing to click. */
  building?: boolean;
  /** Someone else's card, in their colour. */
  theirs?: boolean;
  symbolsOnly?: boolean;
  className?: string;
}

/**
 * A card style's colours, handed down as the same variables the theme uses, so
 * every state (marked, called, won, hover) follows the style without its own
 * rules. Symbols take the text colour there: a style's mark colour can be too
 * pale to draw with (Classic's mint on white).
 */
function styleVars(styles: CardStyles | undefined): CSSProperties | undefined {
  if (!styles?.squareBg && !styles?.squareBgMarked) return undefined;
  const text = styles.textColor;
  return {
    backgroundColor: styles.cardBg,
    '--card': styles.squareBg,
    '--hue': styles.squareBgMarked,
    '--free': styles.squareBgFree,
    ...(text && {
      '--foreground': text,
      '--ink': text,
      '--symbol': text,
      '--muted-foreground': `color-mix(in srgb, ${text} 70%, ${styles.squareBg ?? 'transparent'})`,
    }),
  } as CSSProperties;
}

/** A bingo card: one solid square, split by thin gaps, at any size the caller gives it. */
export function BingoBoard({
  items,
  boardSize,
  styles,
  markedIndices,
  calledIndices,
  winLine,
  onMarkSquare,
  building = false,
  theirs = false,
  symbolsOnly = false,
  className,
}: BingoBoardProps) {
  return (
    <div
      style={{ gridTemplateColumns: `repeat(${boardSize}, minmax(0, 1fr))`, ...styleVars(styles) }}
      className={cn('board', theirs && 'is-theirs', winLine && 'is-won', className)}
    >
      {Array.from({ length: boardSize * boardSize }, (_, gridIndex) => {
        // FREE is wherever its flag is: 3×3 and 4×4 put it at a random square.
        const item = items[gridIndex] ?? { text: '' };
        const isFree = item.isFreeSpace === true;
        return (
          <div key={gridIndex} className="@container min-w-0">
            <BingoSquare
              item={item}
              isMarked={markedIndices ? isFree || markedIndices.has(gridIndex) : false}
              isCalled={calledIndices?.has(gridIndex)}
              isLine={winLine?.has(gridIndex)}
              onMark={onMarkSquare && !(building && !item.text) ? () => onMarkSquare(gridIndex) : undefined}
              building={building}
              game={squareGame(styles?.legend, item.gameTagId, isFree)}
              symbolOnly={symbolsOnly}
            />
          </div>
        );
      })}
    </div>
  );
}
