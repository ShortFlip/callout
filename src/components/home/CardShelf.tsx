'use client';

import { useMemo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { BingoBoard } from '@/components/board/BingoBoard';
import { BoardLegend } from '@/components/board/BoardLegend';
import { IconButton, IconLink } from '@/components/ui/icon-button';
import { cardLegend } from '@/lib/library/legend';
import { previewSquares } from '@/lib/library/preview';
import { slotsFor } from '@/lib/game/card-builder';
import type { CardStyles, CardTemplate } from '@/types/card';

interface CardShelfProps {
  cards: CardTemplate[];
  chosen: CardTemplate;
  onChoose: (card: CardTemplate) => void;
  onRemove: (card: CardTemplate) => void;
}

/**
 * Tonight's card, full size and readable, with the next one on either side.
 * Clicking a side card brings it to the middle, and the row wraps round, so any
 * number of cards is reachable from two targets that never move.
 */
export function CardShelf({ cards, chosen, onChoose, onRemove }: CardShelfProps) {
  const at = cards.findIndex((card) => card.id === chosen.id);
  const next = cards[(at + 1) % cards.length];
  const before = cards[(at - 1 + cards.length) % cards.length];
  const squares = useMemo(() => previewSquares(chosen), [chosen]);
  const styles = (chosen.styles ?? {}) as CardStyles;
  const games = cardLegend(styles.legend, squares);

  return (
    <section aria-label="Your Cards" data-testid="saved-cards" className="grid min-h-0 grid-rows-[3rem_minmax(0,1fr)_2rem] gap-3">
      <div className="flex min-w-0 items-center justify-center gap-4">
        <h1 className="truncate text-[1.75rem] leading-tight font-semibold text-foreground">{chosen.name}</h1>
        <span className="shrink-0 tabular-nums">
          {cards.length > 3 ? `${at + 1} Of ${cards.length}` : squareCount(chosen)}
        </span>
        {/* The last card hosted without being saved has no saved row to edit or remove. */}
        {chosen.saved ? (
          <span className="flex">
            <IconLink href={`/library?card=${chosen.id}`} icon={Pencil} label={`Edit ${chosen.name}`} />
            <IconButton icon={Trash2} label={`Remove ${chosen.name}`} onClick={() => onRemove(chosen)} />
          </span>
        ) : (
          <span>Not Saved</span>
        )}
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,31rem)_minmax(0,1fr)] gap-6">
        {cards.length > 2 ? <SideCard card={before} onChoose={onChoose} /> : <span />}
        <div className="board-space" data-saved-card={chosen.id}>
          <div className="board-fit">
            <BingoBoard items={squares} boardSize={chosen.board_size} styles={styles} />
          </div>
        </div>
        {cards.length > 1 ? <SideCard card={next} onChoose={onChoose} /> : <span />}
      </div>

      <BoardLegend games={games} className="justify-center" />
    </section>
  );
}

function squareCount(card: CardTemplate): string {
  return `${slotsFor(card.board_size, card.free_space)} Squares`;
}

function SideCard({ card, onChoose }: { card: CardTemplate; onChoose: (card: CardTemplate) => void }) {
  const squares = useMemo(() => previewSquares(card), [card]);
  return (
    <button
      type="button"
      data-saved-card={card.id}
      onClick={() => onChoose(card)}
      className="group grid w-full max-w-[15.5rem] cursor-pointer content-center justify-items-center gap-2 place-self-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-8 focus-visible:ring-offset-background active:opacity-80"
    >
      <span className="mb-1 max-w-full truncate text-xl font-semibold transition-colors duration-150 group-hover:text-foreground">{card.name}</span>
      <BingoBoard items={squares} boardSize={card.board_size} styles={(card.styles ?? {}) as CardStyles} symbolsOnly className="w-full" />
      <span className="text-[max(13px,0.9375rem)]">{squareCount(card)}</span>
      <span className="font-semibold text-foreground transition-colors duration-150 group-hover:text-primary">Use This Card</span>
    </button>
  );
}
