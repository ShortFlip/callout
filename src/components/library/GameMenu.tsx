'use client';

import { ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { GameGlyph } from './GameGlyph';
import type { Tag } from '@/types/library';

// Radio values are strings; this stands in for null (No Game) and can never be a uuid.
const NONE = '__none';

/** Which game a new item belongs to. Closes on a pick and hands focus to `finalFocus`, so typing carries on. */
export function GamePicker({
  games,
  value,
  onChange,
  finalFocus,
}: {
  games: Tag[];
  value: string | null;
  onChange: (gameTagId: string | null) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const current = games.find((g) => g.id === value) ?? null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="New Item Game"
        className="flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-foreground outline-none transition-colors duration-150 hover:bg-card active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-card"
      >
        {current && <GameGlyph game={current} />}
        <span className="truncate">{current ? current.name : 'No Game'}</span>
        <ChevronDown className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" finalFocus={finalFocus}>
        <DropdownMenuRadioGroup
          value={value ?? NONE}
          onValueChange={(next: string) => onChange(next === NONE ? null : next)}
        >
          {games.map((g) => (
            <DropdownMenuRadioItem key={g.id} value={g.id} closeOnClick>
              <GameGlyph game={g} />
              {g.name}
            </DropdownMenuRadioItem>
          ))}
          {games.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuRadioItem value={NONE} closeOnClick>
            <GameGlyph game={null} />
            No Game
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
