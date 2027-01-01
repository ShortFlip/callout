'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { useGameStore } from '@/stores/gameStore';

/**
 * Scrollable history of all items called so far.
 * Items that appear on the current player's card are highlighted.
 */
export function CalledItems() {
  const { callList, calledCount, templateItems, myCard } = useGameStore();

  // Build a set of original indices that appear on this player's card
  // so we can highlight relevant called items
  const onMyCard = useMemo(() => {
    const indices = new Set<number>();
    myCard.forEach((item) => {
      if (item.originalIndex !== undefined) indices.add(item.originalIndex);
    });
    return indices;
  }, [myCard]);

  const calledItems = callList
    .slice(0, calledCount)
    .reverse() // most recent first
    .map((idx) => ({ idx, item: templateItems[idx] }))
    .filter(({ item }) => item);

  if (calledItems.length === 0) {
    return (
      <div className="text-center py-4 text-[13px] text-muted-foreground">
        No Items Called Yet
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {calledItems.map(({ idx, item }, i) => (
        <span
          key={`${idx}-${i}`}
          className={cn(
            'rounded-md px-2.5 py-1 text-[max(13px,0.9375rem)]',
            // The newest call is solid; older ones only say whether I have them.
            i === 0 ? 'bg-primary font-semibold text-ink'
              : onMyCard.has(idx) ? 'bg-card text-foreground'
              : 'bg-card/50 text-muted-foreground',
          )}
        >
          {item.text}
        </span>
      ))}
    </div>
  );
}
