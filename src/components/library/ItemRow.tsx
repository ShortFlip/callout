'use client';

import { memo, useRef, useState } from 'react';
import { Check, Square, SquareCheckBig } from 'lucide-react';
import { cn } from '@/lib/utils';
import { GameGlyph } from './GameGlyph';
import { hitRate, type ItemHeat } from '@/lib/library/heat';
import type { LibraryItem, Tag } from '@/types/library';

interface ItemRowProps {
  item: LibraryItem;
  game: Tag | null;
  onCard: boolean;
  /** Put the item on the card, or take it off when `on` (it is already there). */
  onToggleCard: (id: string, on: boolean) => void;
  /** Selecting: a click ticks the row instead of touching the card. */
  selecting: boolean;
  selected: boolean;
  onToggleSelected: (id: string) => void;
  /** Sorted by heat: show how often it gets marked. */
  showHeat: boolean;
  heat: ItemHeat | undefined;
  /** Being renamed. */
  editing: boolean;
  onRename: (id: string, text: string) => Promise<boolean>;
  onStopEditing: () => void;
  /** Non-zero while the row is lit after it was added. A new number restarts the fade. */
  flash: number;
}

/**
 * One library item, lit and ticked while it is on the card. Memoised: a
 * library can run to hundreds of rows and most renders change one of them.
 */
export const ItemRow = memo(function ItemRow({
  item,
  game,
  onCard,
  onToggleCard,
  selecting,
  selected,
  onToggleSelected,
  showHeat,
  heat,
  editing,
  onRename,
  onStopEditing,
  flash,
}: ItemRowProps) {
  const rate = hitRate(heat);
  const lit = selecting ? selected : onCard;
  const Box = selected ? SquareCheckBig : Square;

  return (
    <li data-item-id={item.id} className="relative isolate min-w-0">
      {/* Keyed by the flash number, so lighting the same row again replays the fade. */}
      {flash > 0 && <span key={flash} aria-hidden data-testid="item-flash" className="item-flash pointer-events-none absolute inset-y-0 -inset-x-2 -z-10 rounded-lg" />}
      {editing ? (
        <RenameField item={item} onRename={onRename} onStop={onStopEditing} />
      ) : (
        <button
          type="button"
          aria-pressed={lit}
          title={item.text}
          onClick={() => (selecting ? onToggleSelected(item.id) : onToggleCard(item.id, onCard))}
          className={cn(
            'flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md text-left outline-none transition-colors duration-150 hover:text-foreground active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            lit && 'text-foreground',
          )}
        >
          {selecting && <Box className={cn('size-[1.125rem] shrink-0', selected && 'text-primary')} />}
          <span className={cn('flex shrink-0', !lit && '[--symbol:currentColor]')}><GameGlyph game={game} /></span>
          <span className="min-w-0 flex-1 truncate">{item.text}</span>
          {showHeat && (
            <span
              className="shrink-0 tabular-nums"
              title={heat && rate !== null ? `Marked ${heat.marked} Of ${heat.appearances} Times` : 'Never On A Card Yet'}
              data-testid="item-heat"
            >
              {rate === null ? 'New' : `${Math.round(rate * 100)}%`}
            </span>
          )}
          {onCard && <Check aria-label="On The Card" className="size-[1.125rem] shrink-0 text-primary" />}
        </button>
      )}
    </li>
  );
});

function RenameField({ item, onRename, onStop }: { item: LibraryItem; onRename: ItemRowProps['onRename']; onStop: () => void }) {
  const [text, setText] = useState(item.text);
  const [saving, setSaving] = useState(false);
  // Set as the field closes, so the blur that follows cannot save a second
  // time or undo an Escape.
  const closing = useRef(false);

  function stop() {
    closing.current = true;
    onStop();
  }

  async function commit() {
    if (closing.current || saving) return;
    const next = text.trim();
    if (!next || next === item.text) return stop();
    setSaving(true);
    const ok = await onRename(item.id, next);
    setSaving(false);
    if (ok) stop();
  }

  return (
    <input
      value={text}
      autoFocus
      disabled={saving}
      aria-label="Item Text"
      aria-invalid={!text.trim()}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); void commit(); }
        if (e.key === 'Escape') { e.preventDefault(); stop(); }
      }}
      // Clicking away saves a real change, like a spreadsheet cell; Escape is the way out.
      onBlur={() => void commit()}
      className="h-8 w-full border-b-2 border-primary bg-transparent text-foreground outline-none aria-invalid:border-destructive disabled:opacity-60"
    />
  );
}
