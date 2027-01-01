'use client';

import { GameMark } from './GameMark';
import { cn } from '@/lib/utils';
import type { BoardGame } from '@/lib/library/legend';

interface BoardLegendProps {
  /** The games on this card, in legend order (see cardLegend). Empty renders nothing. */
  games: BoardGame[];
  /** `column` is the big list beside a board; it drops to symbols when its column is narrow. */
  layout?: 'row' | 'column';
  className?: string;
}

/** The key to a card's symbols: each game's symbol, drawn exactly as on the squares, then its name. */
export function BoardLegend({ games, layout = 'row', className }: BoardLegendProps) {
  if (games.length === 0) return null;
  const column = layout === 'column';

  return (
    <ul
      aria-label="Games on this card"
      className={cn(column ? 'grid gap-6 text-xl' : 'flex flex-wrap items-center gap-x-6 gap-y-1', 'text-foreground', className)}
    >
      {games.map((game) => (
        <li key={game.gameTagId} title={game.name} className={cn('flex items-center', column ? 'gap-3' : 'gap-2')}>
          <GameMark icon={game.icon} logoUrl={game.logoUrl} className={cn('symbol', column ? 'size-7' : 'size-5')} />
          <span className={cn('whitespace-nowrap', column && '@max-[10rem]:sr-only')}>{game.name}</span>
        </li>
      ))}
    </ul>
  );
}
