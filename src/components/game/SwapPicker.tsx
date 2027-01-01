'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Dices, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GameMark } from '@/components/board/GameMark';
import { BTN, BTN_PRIMARY } from '@/components/library/GameGlyph';
import { pairReplacements, swapItemKey, type SwapPlan, type SwapReplacements } from '@/lib/game/swap-games';
import { cn } from '@/lib/utils';
import { SECTION_LABEL } from '@/lib/label';
import type { BoardGame } from '@/lib/library/legend';
import type { SquareItem } from '@/types/card';

/** One side of a swap: the game's id and name, plus its mark when the legend can draw one. */
export interface SwapSide {
  gameTagId: string;
  name: string;
  game?: BoardGame;
}

interface SwapPickerProps {
  /** The direction the host chose; null keeps the dialog closed. */
  pending: { drop: SwapSide; target: SwapSide } | null;
  onClose: () => void;
  onLoadPlan: (dropGameTagId: string, targetGameTagId: string) => Promise<SwapPlan>;
  onSwap: (dropGameTagId: string, targetGameTagId: string, replacements: SwapReplacements) => Promise<void>;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; plan: SwapPlan };

/**
 * Both lists scroll inside the dialog: a 5×5 card can drop 14 squares, and at
 * 800px tall an unbounded list pushes the footer off screen.
 */
const LIST = 'max-h-[min(24rem,calc(100dvh-20rem))] overflow-y-auto pr-2 [scrollbar-width:thin]';
const ROW = 'flex h-9 w-full items-center gap-2.5 text-left';

/** A square's label in a list: its text, or "Image" for a picture-only square. */
function itemLabel(item: SquareItem): string {
  return item.text?.trim() || 'Image';
}

function Mark({ side }: { side: SwapSide }) {
  if (!side.game) return null;
  return <GameMark icon={side.game.icon} logoUrl={side.game.logoUrl} className="symbol size-[1.125rem]" />;
}

/**
 * The host's swap, as a choice rather than a dice roll: "which Modern Warfare
 * squares go in place of the Rocket League ones?" The dropped items are the
 * same on every card (one shared set per night), so the host picks once and
 * each pick lands on every card holding that item.
 *
 * The plan is loaded each time the dialog opens, never cached: a mark made a
 * second ago takes its item out of the list, and the library may have grown
 * since the last swap.
 */
export function SwapPicker({ pending, onClose, onLoadPlan, onSwap }: SwapPickerProps) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  // Keys in pick order: the first pick replaces the first dropped item.
  const [picks, setPicks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // The loader is a fresh function on every RoomClient render (each mark
  // re-renders it). Read through a ref so a render mid-pick never reloads the
  // plan and wipes the host's picks.
  const loadPlanRef = useRef(onLoadPlan);
  useEffect(() => { loadPlanRef.current = onLoadPlan; }, [onLoadPlan]);

  const dropId = pending?.drop.gameTagId;
  const targetId = pending?.target.gameTagId;

  // A new direction (or Try Again) starts from a blank, loading dialog. This
  // is reset during render, not in the effect below, so the stale plan never
  // paints for a frame and React skips the cascading re-render an effect
  // setState would cause (react-hooks/set-state-in-effect).
  const loadKey = `${dropId}|${targetId}|${attempt}`;
  const [loadedKey, setLoadedKey] = useState(loadKey);
  if (loadedKey !== loadKey) {
    setLoadedKey(loadKey);
    setLoad({ status: 'loading' });
    setPicks([]);
  }

  useEffect(() => {
    if (!dropId || !targetId) return;
    // A stale answer (the host closed and reopened another direction) must not
    // land in the new dialog.
    let current = true;
    loadPlanRef.current(dropId, targetId).then(
      (plan) => { if (current) setLoad({ status: 'ready', plan }); },
      (error: unknown) => {
        console.error('Failed to load the swap picker:', error);
        if (current) setLoad({ status: 'error' });
      },
    );
    return () => { current = false; };
  }, [dropId, targetId, attempt]);

  const plan = load.status === 'ready' ? load.plan : null;
  // Fewer candidates than dropped items: the host picks all there are and the
  // rest stay as they are (the swap's "couldn't be swapped" toast says so).
  const need = plan ? Math.min(plan.dropped.length, plan.candidates.length) : 0;
  const byKey = new Map((plan?.candidates ?? []).map((item) => [swapItemKey(item), item]));
  const pickedItems = picks.flatMap((key) => byKey.get(key) ?? []);

  const toggle = useCallback(
    (key: string) => {
      setPicks((current) => {
        if (current.includes(key)) return current.filter((k) => k !== key);
        if (current.length >= need) return current;
        return [...current, key];
      });
    },
    [need],
  );

  async function confirm() {
    if (!pending || !plan || busy) return;
    setBusy(true);
    try {
      await onSwap(pending.drop.gameTagId, pending.target.gameTagId, pairReplacements(plan.dropped, pickedItems));
    } finally {
      setBusy(false);
      onClose();
    }
  }

  const drop = pending?.drop;
  const target = pending?.target;

  return (
    <Dialog open={!!pending} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="gap-5 p-6 sm:max-w-3xl" data-testid="swap-picker">
        <DialogHeader>
          <DialogTitle className="flex min-w-0 items-center gap-2.5 pr-8 text-[1.75rem] font-semibold [&_.symbol]:size-6">
            {drop && <Mark side={drop} />}
            <span className="truncate pb-1">{drop?.name}</span>
            <ArrowRight aria-label="To" className="size-6 shrink-0 text-muted-foreground" />
            {target && <Mark side={target} />}
            <span className="truncate pb-1">{target?.name}</span>
          </DialogTitle>
          <DialogDescription>
            {drop && target
              ? `Every card gets the same swap. Marked squares stay put.`
              : ''}
          </DialogDescription>
        </DialogHeader>

        {load.status === 'loading' && (
          // Skeleton rows in the two lists' shape, not a lone spinner: the dialog
          // keeps its size while the squares load (design rule 61).
          <div
            className="grid grid-cols-2 gap-8"
            data-testid="swap-loading"
            aria-busy="true"
            aria-label={`Loading ${target?.name ?? ''} squares`}
          >
            {[0, 1].map((col) => (
              <div key={col} className="flex flex-col gap-1">
                <div className="mb-2 h-5 w-24 rounded-sm bg-muted animate-pulse" />
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-8 rounded-lg bg-muted animate-pulse" />
                ))}
              </div>
            ))}
          </div>
        )}

        {load.status === 'error' && (
          <div className="flex flex-col items-center gap-3 py-8 text-center" data-testid="swap-error">
            <p className="text-sm text-destructive">Couldn&apos;t load the squares to swap.</p>
            <Button variant="secondary" className={BTN} onClick={() => setAttempt((n) => n + 1)}>
              Try Again
            </Button>
          </div>
        )}

        {plan && plan.dropped.length === 0 && (
          <p className="py-8 text-center text-muted-foreground">
            Nothing to swap: every {drop?.name} square is already marked.
          </p>
        )}

        {plan && plan.dropped.length > 0 && (
          <div className="grid grid-cols-2 gap-8 text-muted-foreground">
            {/* Left: what goes, and what each one becomes as the picks fill in. */}
            <section className="min-w-0">
              <h3 className={cn(SECTION_LABEL, 'mb-2')}>Coming Off</h3>
              <ul className={LIST} data-testid="swap-dropped">
                {plan.dropped.map((item, index) => {
                  const pick = pickedItems[index];
                  return (
                    <li key={swapItemKey(item)} data-item={itemLabel(item)} className={ROW}>
                      <span title={itemLabel(item)} className={cn('min-w-0 flex-1 truncate', pick && 'line-through')}>{itemLabel(item)}</span>
                      <ArrowRight className="size-4 shrink-0" />
                      <span title={pick && itemLabel(pick)} className={cn('min-w-0 flex-1 truncate', pick && 'text-foreground')}>
                        {pick ? itemLabel(pick) : index < need ? '' : 'Stays'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Right: the target game's items, none of which is on any card yet. */}
            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className={SECTION_LABEL}>Going On</h3>
                <span className={cn('text-sm tabular-nums', picks.length === need && 'text-primary')} data-testid="swap-count">
                  {picks.length} Of {need}
                </span>
              </div>
              {plan.candidates.length === 0 ? (
                <p className="py-4">
                  Every {target?.name} item is already on a card. Add more in the Library.
                </p>
              ) : (
                <ul className={LIST} data-testid="swap-candidates">
                  {plan.candidates.map((item) => {
                    const key = swapItemKey(item);
                    const order = picks.indexOf(key);
                    const picked = order >= 0;
                    const full = !picked && picks.length >= need;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-pressed={picked}
                          data-item={itemLabel(item)}
                          title={itemLabel(item)}
                          disabled={full || busy}
                          onClick={() => toggle(key)}
                          className={cn(
                            ROW,
                            'cursor-pointer rounded-md outline-none transition-colors duration-150 hover:text-foreground active:opacity-80',
                            'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default disabled:opacity-50',
                            picked && 'text-foreground',
                          )}
                        >
                          {target && <span className={cn('flex shrink-0', !picked && '[--symbol:currentColor]')}><Mark side={target} /></span>}
                          <span className="min-w-0 flex-1 truncate">{itemLabel(item)}</span>
                          {/* The number is which square on the left it takes. */}
                          {picked && <span className="shrink-0 font-semibold text-primary tabular-nums">{order + 1}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}

        <DialogFooter className="sm:justify-between">
          <Button
            variant="secondary"
            className={cn(BTN, 'h-10 px-4')}
            disabled={!plan || need === 0 || busy}
            onClick={() => plan && setPicks(plan.suggested.map(swapItemKey))}
            data-testid="swap-pick-for-me"
          >
            <Dices />
            Pick For Me
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" className={cn(BTN, 'h-10 px-4')} disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              className={cn(BTN_PRIMARY, 'h-10 px-5')}
              disabled={!plan || need === 0 || picks.length !== need || busy}
              onClick={() => { void confirm(); }}
              data-testid="swap-confirm"
            >
              {busy && <Loader2 className="animate-spin" />}
              Swap Squares
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
