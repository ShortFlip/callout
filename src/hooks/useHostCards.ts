'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { usePlayer } from '@/hooks/usePlayer';
import { LibraryError, loadHostChoices, restoreCard, unsaveCard } from '@/lib/library/api';
import { chooseDefaultCard } from '@/lib/library/hosting';
import { retryRead } from '@/lib/utils/retry';
import type { CardTemplate } from '@/types/card';

/**
 * The cards Home can host: every saved one, newest first, plus the last card
 * hosted when it was never saved. The last hosted card starts chosen, so the
 * usual night is one click.
 */
export function useHostCards() {
  const { player } = usePlayer();
  const [cards, setCards] = useState<CardTemplate[] | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  // A failed read says so, never "no cards yet" (2026-10-07 audit).
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (ownerId: string, isCurrent: () => boolean = () => true) => {
    try {
      const { saved, lastRoomCard } = await retryRead(() => loadHostChoices(ownerId));
      if (!isCurrent()) return;
      const choice = chooseDefaultCard(saved, lastRoomCard);
      setCards(choice.lastUnsaved ? [choice.lastUnsaved, ...saved] : saved);
      setChosenId(choice.selectedId);
      setFailed(false);
    } catch (error) {
      console.error('Failed to load the cards to host:', error);
      if (isCurrent()) setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!player) return;
    let cancelled = false;
    // load() only sets state after its read resolves, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(player.id, () => !cancelled);
    return () => { cancelled = true; };
  }, [player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Remove acts at once and offers Undo instead of asking first (rule 77).
   * It only sets saved = false: past nights still read their card's row.
   */
  async function remove(card: CardTemplate) {
    const index = cards?.findIndex((c) => c.id === card.id) ?? 0;
    try {
      await unsaveCard(card.id, card.name);
      setCards((prev) => prev && prev.filter((c) => c.id !== card.id));
      toast.success(`Removed “${card.name}” from Saved Cards.`, {
        action: { label: 'Undo', onClick: () => void undoRemove(card, index) },
      });
    } catch (error) {
      toast.error(error instanceof LibraryError ? error.message : `Could not remove “${card.name}”.`);
    }
  }

  async function undoRemove(card: CardTemplate, index: number) {
    try {
      await restoreCard(card.id, card.name);
      setCards((prev) => {
        if (!prev || prev.some((c) => c.id === card.id)) return prev;
        return prev.toSpliced(Math.min(index, prev.length), 0, card);
      });
      setChosenId(card.id);
    } catch (error) {
      toast.error(error instanceof LibraryError ? error.message : `Could not bring back “${card.name}”.`);
    }
  }

  // The chosen card may just have been removed; the first one takes its place.
  const chosen = cards?.find((card) => card.id === chosenId) ?? cards?.[0] ?? null;
  return {
    cards,
    chosen,
    choose: (card: CardTemplate) => setChosenId(card.id),
    remove,
    failed,
    retry: () => (player ? load(player.id) : Promise.resolve()),
  };
}
