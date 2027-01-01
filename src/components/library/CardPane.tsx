'use client';

import { useMemo, useRef, useState } from 'react';
import { Check, Eraser, FolderOpen, Palette, Save } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BingoBoard } from '@/components/board/BingoBoard';
import { IconButton } from '@/components/ui/icon-button';
import { slotsFor } from '@/lib/game/card-builder';
import { CARD_PRESETS } from '@/lib/card-styles';
import { sameName } from '@/lib/library/api';
import { cardStyles, placeSquares, squareKeys } from '@/lib/library/card-draft';
import { notify } from '@/lib/library/notify';
import { cn } from '@/lib/utils';
import { emptySlots, useLibraryStore } from '@/stores/libraryStore';
import { ConfirmDialog } from './TagDialogs';
import type { SquareItem } from '@/types/card';

const SIZES = [3, 4, 5, 6] as const;

/** A setting that is a word in the card's top line. */
const WORD =
  'h-10 cursor-pointer rounded-lg px-2 whitespace-nowrap tabular-nums outline-none transition-colors duration-150 hover:bg-card hover:text-foreground active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-card aria-expanded:text-foreground';

/**
 * The card being built, drawn as the card it will be (decision 0004). A click
 * on a square takes it off; the item list and Randomize put squares on. All of
 * it edits the draft in the library store; only Save writes to the database.
 */
export function CardPane() {
  const tags = useLibraryStore((s) => s.tags);
  const draft = useLibraryStore((s) => s.draft);
  const savedCards = useLibraryStore((s) => s.savedCards);
  const store = useLibraryStore.getState;

  const [replaceTarget, setReplaceTarget] = useState<{ id: string; name: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const slots = slotsFor(draft.boardSize, draft.freeSpace);
  const filled = draft.set.length;
  const empty = emptySlots(draft);
  const keys = useMemo(() => squareKeys(draft.set), [draft.set]);

  // Kept as the squares change, so taking one off leaves a hole instead of
  // pulling the rest along. Worked out while rendering, so no frame shows the
  // old places with the new squares.
  const [places, setPlaces] = useState(() => placeSquares([], keys, slots));
  const [placedFor, setPlacedFor] = useState({ keys, slots });
  if (placedFor.keys !== keys || placedFor.slots !== slots) {
    setPlacedFor({ keys, slots });
    setPlaces(placeSquares(places, keys, slots));
  }

  const board = useMemo(() => {
    const byKey = new Map(draft.set.map((square, i) => [keys[i], square]));
    const squares: SquareItem[] = places.map((key) => (key !== null && byKey.get(key)) || { text: '' });
    // An even card has no middle, and the round deals Free anywhere, so here it goes last.
    const free = draft.freeSpace ? (draft.boardSize % 2 === 1 ? Math.floor((slots + 1) / 2) : slots) : -1;
    if (free >= 0) squares.splice(free, 0, { text: 'Free', isFreeSpace: true });
    return { squares, free };
  }, [draft.set, draft.freeSpace, draft.boardSize, keys, places, slots]);

  function takeOff(gridIndex: number) {
    const key = places[board.free >= 0 && gridIndex > board.free ? gridIndex - 1 : gridIndex];
    const index = key === null ? -1 : keys.indexOf(key);
    if (index >= 0) store().removeSquare(index);
  }

  async function save(targetId: string | null) {
    setSaving(true);
    const name = draft.name.trim();
    const ok = await store().saveCard(targetId);
    setSaving(false);
    if (ok) notify.success(`Saved “${name}”`);
  }

  // Save stays clickable and says what is missing: a greyed-out icon could not.
  function onSave() {
    if (empty > 0) {
      notify.info(`Fill the card first: ${empty} ${empty === 1 ? 'square' : 'squares'} to go`);
      return;
    }
    if (draft.name.trim().length === 0) {
      notify.info('Name the card to save it.');
      nameRef.current?.focus();
      return;
    }
    const match = savedCards.find((card) => sameName(card.name, draft.name));
    if (!match) {
      void save(null); // a new name: a new saved card, even when this draft was loaded from another
    } else if (match.id === draft.templateId) {
      void save(match.id); // the loaded card under its own name: update it
    } else {
      setReplaceTarget({ id: match.id, name: match.name });
    }
  }

  return (
    <section aria-label="Card" className="grid min-h-0 content-start gap-3">
      <div className="flex h-10 items-center gap-2">
        <input
          ref={nameRef}
          value={draft.name}
          onChange={(e) => store().setName(e.target.value)}
          placeholder="Card Name"
          aria-label="Card Name"
          maxLength={60}
          className="mr-2 h-10 w-full min-w-0 flex-1 border-b-2 border-input bg-transparent text-[1.75rem] font-semibold text-foreground outline-none transition-colors duration-150 placeholder:font-normal placeholder:text-muted-foreground hover:border-muted-foreground focus:border-primary"
        />
        <DropdownMenu>
          <DropdownMenuTrigger className={WORD} aria-label={`Size: ${draft.boardSize} By ${draft.boardSize}`}>
            {draft.boardSize}x{draft.boardSize}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center">
            {SIZES.map((n) => (
              <DropdownMenuItem key={n} onClick={() => { if (n !== draft.boardSize) store().setBoardSize(n); }} className="justify-between tabular-nums">
                {n}x{n}
                {n === draft.boardSize && <Check />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          role="switch"
          aria-checked={draft.freeSpace}
          onClick={() => store().setFreeSpace(!draft.freeSpace)}
          className={cn(WORD, draft.freeSpace ? 'text-foreground' : 'line-through')}
        >
          Free Space
        </button>

        <div className="flex">
          <DropdownMenu>
            <DropdownMenuTrigger className="icon-btn" aria-label="Load Saved Card"><FolderOpen /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-72">
              {savedCards.length === 0 && <DropdownMenuItem disabled>No Saved Cards Yet</DropdownMenuItem>}
              {savedCards.map((card) => (
                <DropdownMenuItem key={card.id} onClick={() => store().loadCard(card)} className="justify-between gap-3">
                  <span className="truncate" title={card.name}>{card.name}</span>
                  <span className="shrink-0 tabular-nums">{card.board_size}x{card.board_size}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger className="icon-btn" aria-label="Card Style"><Palette /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {CARD_PRESETS.map((preset) => (
                <DropdownMenuItem key={preset.id} onClick={() => store().setStylePreset(preset.id)} className="justify-between">
                  {preset.label}
                  {preset.id === draft.stylePreset && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton icon={Eraser} label="Clear Card" disabled={filled === 0} onClick={() => setConfirmClear(true)} />
          <IconButton icon={Save} label="Save Card" busy={saving} onClick={onSave} />
        </div>
      </div>

      <BingoBoard
        items={board.squares}
        boardSize={draft.boardSize}
        styles={cardStyles(draft.stylePreset, draft.set, tags)}
        onMarkSquare={takeOff}
        building
      />

      <ConfirmDialog
        open={replaceTarget !== null}
        onOpenChange={(open) => { if (!open) setReplaceTarget(null); }}
        title={`Replace “${replaceTarget?.name ?? ''}”?`}
        body="Your saved card with this name is overwritten by this one."
        confirmLabel="Replace"
        onConfirm={async () => { if (replaceTarget) await save(replaceTarget.id); }}
      />
      {/* Clearing throws away hand-picked squares in one click, so it asks once. */}
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear The Card?"
        body={`${filled === 1 ? 'The one square comes' : `All ${filled} squares come`} off. Your library is not touched.`}
        confirmLabel="Clear Card"
        destructive
        onConfirm={() => store().clearCard()}
      />
    </section>
  );
}
