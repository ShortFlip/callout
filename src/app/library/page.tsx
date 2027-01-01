'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { LoadError } from '@/components/layout/LoadError';
import { BrandLink, MainNav, TopBar } from '@/components/layout/TopBar';
import { CardPane } from '@/components/library/CardPane';
import { GameMix } from '@/components/library/GameMix';
import { ItemsPane } from '@/components/library/ItemsPane';
import { SkeletonRows } from '@/components/ui/skeleton-rows';
import { usePlayer } from '@/hooks/usePlayer';
import { LibraryError, loadCard } from '@/lib/library/api';
import { notify } from '@/lib/library/notify';
import { useLibraryStore, withdrawUndo } from '@/stores/libraryStore';

/**
 * The card on the left as the biggest square the window allows, everything
 * that fills it on the right. The sums are the rest of the page: 11.5rem of
 * bars and gaps above and below the card, 35.5rem beside it.
 */
function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="fit-screen grid h-screen grid-rows-[3rem_minmax(0,1fr)] gap-3 overflow-hidden px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground">
      <TopBar left={<BrandLink />} right={<MainNav />} />
      <h1 className="sr-only">Library</h1>
      <div className="grid min-h-0 grid-cols-[min(calc(100vh-11.5rem),calc(100vw-35.5rem))_minmax(0,1fr)] gap-14">{children}</div>
    </main>
  );
}

/**
 * /library — every bingo item the player has written, and a card built from
 * them. Owner only: everything is read and written for the current player's id.
 */
function LibraryPageContent() {
  const { player, isLoading: playerLoading } = usePlayer();
  const router = useRouter();
  const searchParams = useSearchParams();
  // `?card=<id>` opens a saved card (Saved Cards' Edit links here).
  const linkedCardId = searchParams.get('card');
  // `?new` starts an empty card (New Card in the top bar links here). Undo brings back what it replaced.
  const startsNew = searchParams.has('new');

  const loaded = useLibraryStore((s) => s.loaded && s.ownerId === player?.id);
  const loadFailed = useLibraryStore((s) => s.loadFailed);
  // Whose library is loaded and draft restored: only then can a link replace that draft.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  // One init per player: the store is global, so a re-render must not reload over edits.
  const initFor = useRef<string | null>(null);

  // The first load, and what Try Again re-runs after it failed. Outside the
  // effect because initFor (rightly) stops the effect from running it twice.
  const init = useCallback(async (ownerId: string) => {
    const store = useLibraryStore.getState();
    if (!(await store.load(ownerId))) return;
    store.restoreDraft();
    setReadyFor(ownerId);
  }, []);

  useEffect(() => {
    if (!player || initFor.current === player.id) return;
    initFor.current = player.id;
    void init(player.id);
  }, [player, init]);

  // Apart from the load, because New Card can be clicked while already here:
  // then only the address changes.
  useEffect(() => {
    if (!readyFor || (!startsNew && !linkedCardId)) return;
    // Dropped first, so a refresh keeps the edits instead of opening the card over them.
    router.replace('/library');
    if (startsNew) useLibraryStore.getState().newCard();
    if (!linkedCardId) return;
    void (async () => {
      try {
        const card =
          useLibraryStore.getState().savedCards.find((c) => c.id === linkedCardId) ??
          (await loadCard(readyFor, linkedCardId));
        if (card) useLibraryStore.getState().loadCard(card);
        else notify.error('That card could not be found.');
      } catch (error) {
        notify.error(error instanceof LibraryError ? error.message : 'Could not open that card.');
      }
    })();
  }, [readyFor, startsNew, linkedCardId, router]);

  // The Undo offer has no timeout, so it must not follow him into a game.
  useEffect(() => withdrawUndo, []);

  // A failed load gets its own state; the skeleton is only for "still loading".
  if (!playerLoading && player && !loaded && loadFailed) {
    return (
      <Shell>
        <BoardSkeleton className="mt-[3.25rem] self-start [&_.sk-square]:animate-none" />
        <LoadError title="Couldn't Load Your Library" onRetry={() => init(player.id)} className="w-full max-w-sm place-self-center" />
      </Shell>
    );
  }

  if (playerLoading || !loaded) {
    return (
      <Shell>
        <BoardSkeleton className="mt-[3.25rem] self-start" />
        <SkeletonRows count={6} label="Loading your library" className="space-y-4" rowClassName="h-10" />
      </Shell>
    );
  }

  return (
    <Shell>
      <CardPane />
      <div className="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-4">
        <GameMix />
        <ItemsPane />
      </div>
    </Shell>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <LibraryPageContent />
    </Suspense>
  );
}
