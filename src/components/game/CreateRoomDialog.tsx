'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { generateRoomCode } from '@/lib/game/room-code';
import { insertUnsavedCard, LibraryError, loadCard } from '@/lib/library/api';
import {
  cardSplit,
  draftSplit,
  hostCardName,
  type CardSplit,
  type HostCard,
  type HostDraft,
} from '@/lib/library/hosting';
import { usePlayer } from '@/hooks/usePlayer';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { CardSplitWords } from '@/components/library/CardSplitWords';
import { BTN_PRIMARY } from '@/components/library/GameGlyph';
import type { CardTemplate } from '@/types/card';
import type { GameMode } from '@/types/game';
import { SkeletonRows } from '@/components/ui/skeleton-rows';

// Mode picker copy — kept next to the type so adding a mode forces updating both
const GAME_MODES: { value: GameMode; label: string; description: string }[] = [
  {
    value: 'honor',
    label: 'Honor System',
    description: 'No caller — everyone marks squares themselves as things happen.',
  },
  {
    value: 'traditional',
    label: 'Traditional',
    description: 'Host calls items one at a time; only called squares can be marked.',
  },
];

/** A selectable tile (game mode, a card): one look for both pickers. */
function tileClass(selected: boolean): string {
  return cn(
    'w-full rounded-lg border px-3 py-2.5 text-left outline-none transition-colors duration-150',
    'focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
    selected
      ? 'border-primary bg-primary/10 text-foreground'
      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40 active:bg-muted',
  );
}

/** A card as one summary: name, size and the game split. */
interface CardSummary {
  name: string;
  boardSize: number;
  split: CardSplit;
}

function summaryOfRow(card: CardTemplate): CardSummary {
  return { name: card.name, boardSize: card.board_size, split: cardSplit(card) };
}

function summaryOfDraft(draft: HostDraft): CardSummary {
  return { name: hostCardName(draft.name), boardSize: draft.boardSize, split: draftSplit(draft) };
}

interface CreateRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What to host: Home's chosen card, or the library's draft. */
  card: HostCard;
}

export function CreateRoomDialog({ open, onOpenChange, card }: CreateRoomDialogProps) {
  const router = useRouter();
  const { player } = usePlayer();

  // The saved card behind a { kind: 'saved' } prop, read for its summary.
  const [hostedRow, setHostedRow] = useState<CardTemplate | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('honor');
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // A draft's card_templates row, once inserted. If the room insert then
  // fails, Create Room again reuses it rather than leaving a second copy.
  const insertedDraft = useRef<{ draft: HostDraft; id: string } | null>(null);

  const savedId = card.kind === 'saved' ? card.templateId : null;

  // Read the saved card each time the dialog opens: it may have been edited since.
  useEffect(() => {
    if (!open || !player) return;
    if (!savedId) return; // a draft carries everything needed in the prop

    let cancelled = false;
    const ownerId = player.id;
    (async () => {
      setIsLoading(true);
      setLoadFailed(false);
      try {
        const row = await loadCard(ownerId, savedId);
        if (cancelled) return;
        setHostedRow(row);
        if (!row) {
          setLoadFailed(true);
          toast.error('That card could not be found.');
        }
      } catch (error) {
        if (cancelled) return;
        setLoadFailed(true);
        toast.error(error instanceof LibraryError ? error.message : 'Could not load that card.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, player, savedId]);

  const fixedSummary = useMemo<CardSummary | null>(() => {
    if (card.kind === 'draft') return summaryOfDraft(card.draft);
    if (card.kind === 'saved' && hostedRow?.id === card.templateId) return summaryOfRow(hostedRow);
    return null;
  }, [card, hostedRow]);

  const canCreate = fixedSummary !== null && !loadFailed;

  /** The template_id the room gets: the saved card's, or a fresh saved = false row for a draft. */
  async function templateIdFor(ownerId: string): Promise<string> {
    if (card.kind === 'saved') return card.templateId;
    if (insertedDraft.current?.draft === card.draft) return insertedDraft.current.id;
    const id = await insertUnsavedCard(ownerId, card.draft);
    insertedDraft.current = { draft: card.draft, id };
    return id;
  }

  async function handleCreate() {
    if (!player || !canCreate) return;

    setIsCreating(true);
    try {
      const templateId = await templateIdFor(player.id);

      const supabase = createClient();

      // Generate a unique room code — retry on the rare collision
      let joinCode = generateRoomCode();
      const { data: existing } = await supabase
        .from('rooms')
        .select('id')
        .eq('join_code', joinCode)
        .maybeSingle();
      if (existing) joinCode = generateRoomCode(); // one retry is statistically sufficient

      const { data: room, error } = await supabase
        .from('rooms')
        .insert({
          host_id: player.id,
          join_code: joinCode,
          template_id: templateId,
          status: 'waiting',
          settings: {
            winPatterns: ['row', 'column', 'diagonal'],
            gameMode,
          },
        })
        .select()
        .single();

      if (error) throw error;

      onOpenChange(false);
      router.push(`/room/${room.join_code}`);
    } catch (err) {
      console.error('Failed to create room:', err);
      toast.error(err instanceof LibraryError ? err.message : 'Could not create room. Please try again.');
      setIsCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Create a Room</DialogTitle>
          <DialogDescription>
            You&apos;ll get a room code to share with your crew.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">

          {/* Game mode picker */}
          <div className="space-y-1.5">
            <Label>Game Mode</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {GAME_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={gameMode === mode.value}
                  onClick={() => setGameMode(mode.value)}
                  className={tileClass(gameMode === mode.value)}
                >
                  <p className="text-sm font-medium">{mode.label}</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{mode.description}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Card</Label>
            {fixedSummary ? (
              <div
                data-testid="card-summary"
                className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2.5"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-sm font-medium">{fixedSummary.name}</p>
                  <span className="shrink-0 tabular-nums text-[13px] text-muted-foreground">
                    {fixedSummary.boardSize}×{fixedSummary.boardSize}
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  <CardSplitWords split={fixedSummary.split} />
                </p>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                {loadFailed ? (
                  'Could not load this card.'
                ) : (
                  <SkeletonRows count={1} label="Loading the card" className="w-full" rowClassName="h-[58px]" />
                )}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              className={BTN_PRIMARY}
              onClick={handleCreate}
              disabled={!canCreate || isCreating || isLoading}
            >
              {isCreating ? (
                <><Loader2 className="mr-2 size-4 animate-spin" /> Creating…</>
              ) : (
                'Create Room'
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
