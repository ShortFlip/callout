'use client';

import { useState } from 'react';
import { CreateRoomDialog } from '@/components/game/CreateRoomDialog';
import { hostCardFor, type HostCard } from '@/lib/library/hosting';
import { BTN_MAIN } from '@/lib/main-button';
import { emptySlots, useLibraryStore } from '@/stores/libraryStore';

/**
 * What a finished card is for. A saved card shown exactly as saved is hosted
 * by its id; anything else is inserted first as its own unsaved row
 * (hostCardFor decides).
 */
export function HostButton() {
  const draft = useLibraryStore((s) => s.draft);
  const tags = useLibraryStore((s) => s.tags);
  const savedCards = useLibraryStore((s) => s.savedCards);
  // Frozen at the click so the dialog's summary cannot shift under it, and kept
  // after close so the dialog does not empty while it fades out.
  const [card, setCard] = useState<HostCard | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={BTN_MAIN}
        disabled={emptySlots(draft) > 0}
        onClick={() => {
          setCard(hostCardFor(draft, tags, draft.templateId ? savedCards.find((c) => c.id === draft.templateId) : undefined));
          setOpen(true);
        }}
      >
        Host This Card
      </button>
      {card && <CreateRoomDialog open={open} onOpenChange={setOpen} card={card} />}
    </>
  );
}
