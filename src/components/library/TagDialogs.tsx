'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GAME_COLOR_KEYS, GAME_ICONS, GAME_ICON_KEYS } from '@/lib/game-colors';
import { sameName } from '@/lib/library/api';
import { cn } from '@/lib/utils';
import { useLibraryStore } from '@/stores/libraryStore';
import { BTN, BTN_PRIMARY } from './GameGlyph';
import type { GameIconKey, Tag } from '@/types/library';

const titleCase = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

/** The clash message, shown before the insert so the DB's unique index is only the backstop. */
function useNameClash(name: string): string | null {
  const tags = useLibraryStore((s) => s.tags);
  const clash = tags.find((tag) => sameName(tag.name, name));
  return clash ? `You already have a tag called “${clash.name}”.` : null;
}

interface TagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the new tag after it is created (the dialog closes itself). */
  onCreated?: (tag: Tag) => void;
}

/** New Game: a name and the symbol its squares carry. */
export function NewGameDialog({ open, onOpenChange, onCreated }: TagDialogProps) {
  const createTag = useLibraryStore((s) => s.createTag);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<GameIconKey | null>(null);
  const [busy, setBusy] = useState(false);
  const clash = useNameClash(name);
  const ready = name.trim().length > 0 && !!icon && !clash;

  function reset() {
    setName('');
    setIcon(null);
  }

  async function submit() {
    if (!ready) return;
    setBusy(true);
    // Every symbol is drawn in one colour now, but a card's legend skips a game
    // that has none stored, so each new game still gets a key.
    const tag = await createTag({ name, kind: 'game', color: GAME_COLOR_KEYS[0], icon });
    setBusy(false);
    if (!tag) return;
    reset();
    onOpenChange(false);
    onCreated?.(tag);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) reset(); onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">New Game</DialogTitle>
          <DialogDescription>Its symbol shows on every square that belongs to it.</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-5"
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <div className="space-y-2">
            <Label htmlFor="new-game-name">Name</Label>
            <Input
              id="new-game-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rocket League"
              maxLength={40}
              autoFocus
              aria-invalid={!!clash}
            />
            {clash && <p className="text-[13px] text-destructive">{clash}</p>}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium" id="new-game-icon">Symbol</p>
            <div className="flex gap-2" role="radiogroup" aria-labelledby="new-game-icon">
              {GAME_ICON_KEYS.map((key) => {
                const Icon = GAME_ICONS[key];
                const label = key === 'gamepad' ? 'Gamepad' : titleCase(key);
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={icon === key}
                    aria-label={label}
                    title={label}
                    onClick={() => setIcon(key)}
                    className={cn(
                      'grid size-10 place-items-center rounded-lg outline-none transition-colors duration-150',
                      'focus-visible:ring-3 focus-visible:ring-ring/50',
                      icon === key ? 'bg-primary text-ink' : 'text-muted-foreground hover:bg-muted hover:text-foreground active:opacity-80',
                    )}
                  >
                    <Icon className="size-5" />
                  </button>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" className={BTN} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className={BTN_PRIMARY} disabled={!ready || busy}>
              {busy && <Loader2 className="animate-spin" />}
              Create Game
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** New Tag: a name only. Extra tags filter the library; they never show on the board. */
export function NewTagDialog({ open, onOpenChange }: Omit<TagDialogProps, 'onCreated'>) {
  const createTag = useLibraryStore((s) => s.createTag);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const clash = useNameClash(name);
  const ready = name.trim().length > 0 && !clash;

  async function submit() {
    if (!ready) return;
    setBusy(true);
    const tag = await createTag({ name, kind: 'tag' });
    setBusy(false);
    if (!tag) return;
    setName('');
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setName(''); onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">New Tag</DialogTitle>
          <DialogDescription>Tags like Mechanics or Clutch filter your library.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="space-y-2">
            <Label htmlFor="new-tag-name">Name</Label>
            <Input
              id="new-tag-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Mechanics"
              maxLength={40}
              autoFocus
              aria-invalid={!!clash}
            />
            {clash && <p className="text-[13px] text-destructive">{clash}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className={BTN} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className={BTN_PRIMARY} disabled={!ready || busy}>
              {busy && <Loader2 className="animate-spin" />}
              Create Tag
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A plain yes/no for the two destructive moments: deleting items and replacing a saved card. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  destructive,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className={BTN} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            className={destructive ? BTN : BTN_PRIMARY}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onConfirm();
              setBusy(false);
              onOpenChange(false);
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
