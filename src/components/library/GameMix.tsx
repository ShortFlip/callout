'use client';

import { useMemo } from 'react';
import { Dices, Minus, Plus } from 'lucide-react';
import { IconButton } from '@/components/ui/icon-button';
import { slotsFor } from '@/lib/game/card-builder';
import { laneKeysFor, mixForBuild, planFill, stepLane, toggleLane, type LanePlan } from '@/lib/library/card-draft';
import { notify } from '@/lib/library/notify';
import { BTN_MAIN } from '@/lib/main-button';
import { cn } from '@/lib/utils';
import { emptySlots, fillableCounts, poolFor, useLibraryStore } from '@/stores/libraryStore';
import { GameGlyph } from './GameGlyph';

/**
 * Tonight's games, how many squares each one gets, and the one button that
 * deals them. A number covers the whole card: what he picked by hand plus what
 * Randomize would add, so the numbers are always the card he ends up with.
 */
export function GameMix() {
  const items = useLibraryStore((s) => s.items);
  const tags = useLibraryStore((s) => s.tags);
  const draft = useLibraryStore((s) => s.draft);
  const setMix = useLibraryStore((s) => s.setMix);
  const fillEmpty = useLibraryStore((s) => s.fillEmpty);
  const useWholeLibrary = useLibraryStore((s) => s.useWholeLibrary);

  const lanes = useMemo(() => laneKeysFor(poolFor(items, draft), tags), [items, draft, tags]);
  const plan = useMemo(
    () =>
      planFill({
        current: draft.set,
        mix: mixForBuild(draft.mix, lanes),
        slots: slotsFor(draft.boardSize, draft.freeSpace),
        left: fillableCounts(items, draft),
      }),
    [items, draft, lanes],
  );
  const empty = emptySlots(draft);
  const canFill = plan.some((row) => row.draw > 0);

  function toggle(row: LanePlan) {
    const next = toggleLane(plan, row.lane);
    const after = planFill({ current: draft.set, mix: { lanes: next }, slots: slotsFor(draft.boardSize, draft.freeSpace), left: fillableCounts(items, draft) });
    // Off, but the other games cannot fill the card without it: nothing would change, so say why.
    if (row.draw > 0 && after.some((a) => a.lane === row.lane && a.draw === row.draw)) {
      notify.info('The other games have too few items to fill the card.');
      return;
    }
    setMix(next);
  }

  return (
    <div className="grid gap-4">
      {lanes.length > 0 && (
        <div
          role="group"
          aria-label="Games Tonight"
          // Five and a half rows, then it scrolls: the half row shows there is more.
          className="grid max-h-[15rem] gap-y-1 overflow-y-auto [scrollbar-width:thin]"
        >
          {lanes.map((lane) => {
            const row = plan.find((r) => r.lane === lane);
            if (!row) return null;
            const game = tags.find((t) => t.id === lane);
            const name = game?.name ?? 'No Game';
            const total = row.onCard + row.draw;
            const more = stepLane(plan, lane, 1);
            const fewer = stepLane(plan, lane, -1);
            return (
              <div key={lane ?? 'none'} className="flex h-10 items-center gap-3" data-lane={name}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={total > 0}
                  title={name}
                  disabled={empty === 0 || row.left === 0}
                  onClick={() => toggle(row)}
                  className={cn(
                    'flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left text-xl outline-none transition-colors duration-150 hover:text-foreground active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none',
                    total > 0 && 'text-foreground',
                  )}
                >
                  <span className={cn('flex shrink-0', total === 0 && '[--symbol:currentColor]')}><GameGlyph game={game} size="1.25rem" /></span>
                  <span className="truncate pb-0.5">{name}</span>
                </button>
                <span className="flex shrink-0 items-center">
                  <IconButton icon={Minus} label={`Fewer ${name}`} disabled={!fewer} onClick={() => fewer && setMix(fewer)} className="no-tip size-9" />
                  <b
                    data-testid="lane-count"
                    className={cn('w-9 text-center text-xl tabular-nums', total > 0 ? 'font-semibold text-foreground' : 'font-normal')}
                  >
                    {total}
                  </b>
                  <IconButton icon={Plus} label={`More ${name}`} disabled={!more} onClick={() => more && setMix(more)} className="no-tip size-9" />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {draft.poolIds && (
        <p className="flex items-center justify-between gap-3">
          <span>Only This Card&rsquo;s {draft.poolIds.length} Items</span>
          <button
            type="button"
            onClick={useWholeLibrary}
            className="cursor-pointer rounded-sm text-primary outline-none hover:underline active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
          >
            Use Whole Library
          </button>
        </p>
      )}

      <button type="button" className={BTN_MAIN} disabled={!canFill} onClick={fillEmpty} data-testid="randomize">
        <Dices className="size-6" />
        {empty === 0 ? 'Card Is Full' : canFill ? `Randomize ${empty} ${empty === 1 ? 'Square' : 'Squares'}` : 'No Items To Add'}
      </button>
    </div>
  );
}
