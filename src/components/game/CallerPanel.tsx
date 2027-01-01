'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { useGameStore } from '@/stores/gameStore';
import type { SquareItem } from '@/types/card';
import { SECTION_LABEL } from '@/lib/label';

interface CallerPanelProps {
  gameId: string;
  /** False when a friend took the room over and this tab had not heard. */
  confirmHost: () => Promise<boolean>;
  onCallNext: (callsMade: number) => Promise<void>;
}

export function CallerPanel({ gameId, confirmHost, onCallNext }: CallerPanelProps) {
  const { callList, calledCount, templateItems } = useGameStore();
  const [isCalling, setIsCalling] = useState(false);

  const totalItems = callList.length;
  const allCalled = calledCount >= totalItems;
  const currentItemIndex = calledCount > 0 ? callList[calledCount - 1] : null;
  const currentItem: SquareItem | null =
    currentItemIndex !== null ? (templateItems[currentItemIndex] ?? null) : null;
  const nextItemIndex = !allCalled ? callList[calledCount] : null;
  const nextItem: SquareItem | null =
    nextItemIndex !== null ? (templateItems[nextItemIndex] ?? null) : null;

  async function handleCallNext() {
    if (allCalled || isCalling) return;
    setIsCalling(true);
    try {
      if (!(await confirmHost())) return;
      const newCount = calledCount + 1;

      // Persist the new call count to the DB so late joiners can catch up
      const supabase = createClient();
      const { data: moved, error } = await supabase
        .from('games')
        .update({ calls_made: newCount })
        .eq('id', gameId)
        // Only ever forward: whoever hosted before may have called further.
        .lt('calls_made', newCount)
        .select('id');

      if (error) throw error;
      if (moved.length === 0) {
        const { data: game, error: readError } = await supabase.from('games').select('calls_made').eq('id', gameId).single();
        if (readError) throw readError;
        useGameStore.getState().setCalledCount(game.calls_made);
        toast.info('Caught up with the calls so far. Call again for the next one.');
        return;
      }

      // Saved, so show it now: the echo that used to move this screen is lost in a drop.
      // Not if the night moved to another round meanwhile, and never backwards.
      const now = useGameStore.getState();
      if (now.gameId === gameId && newCount > now.calledCount) now.setCalledCount(newCount);
      await onCallNext(newCount);
    } catch (err) {
      console.error('Failed to call next item:', err);
      toast.error('Could not call the next item.');
    } finally {
      setIsCalling(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className={SECTION_LABEL}>
          Caller Panel
        </p>
        <span className="tabular-nums text-[13px] text-muted-foreground">
          {calledCount}/{totalItems}
        </span>
      </div>

      {/* Current item display — 3D flip on each new call.
          perspective lives on the wrapper so the inner card rotates in depth. */}
      <div style={{ perspective: '900px' }}>
        <div
          // Keying on calledCount remounts the card, which restarts the
          // flip animation — no state or effect needed.
          key={calledCount}
          className="call-flip rounded-xl bg-card p-5 min-h-[96px] flex items-center justify-center text-center"
        >
          {currentItem ? (
            <p className="font-display text-xl font-bold leading-snug">
              {currentItem.text}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Hit &ldquo;Call Next&rdquo; to start the game
            </p>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full bg-primary transition-[width] duration-300 rounded-full"
          style={{ width: totalItems ? `${(calledCount / totalItems) * 100}%` : '0%' }}
        />
      </div>

      {/* Next item preview */}
      {nextItem && (
        <p className="text-[13px] text-muted-foreground text-center">
          Up next: <span className="text-foreground font-medium">{nextItem.text}</span>
        </p>
      )}

      <Button
        size="lg"
        className="w-full gap-2"
        onClick={handleCallNext}
        disabled={allCalled || isCalling}
      >
        {isCalling ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <ChevronRight className="w-4 h-4" />
        )}
        {allCalled ? 'All Items Called' : 'Call Next'}
      </Button>
    </div>
  );
}
