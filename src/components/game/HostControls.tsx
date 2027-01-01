'use client';

import { useState } from 'react';
import { ArrowLeftRight, ArrowRight, Check, DoorOpen, Palette, RefreshCw } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconButton } from '@/components/ui/icon-button';
import { SwapPicker, type SwapSide } from './SwapPicker';
import { CARD_PRESETS } from '@/lib/card-styles';
import type { SwapPlan, SwapReplacements } from '@/lib/game/swap-games';

/** The host request in flight, if any. Owned by RoomClient. */
export type HostAction = 'new-round' | 'end-night';

interface HostControlsProps {
  onNewRound: () => void;
  onEndGame: () => void;
  /** Which of New Round / End Night is in flight: that one spins, both are disabled. */
  hostAction: HostAction | null;
  /** New Round is already the big button on this screen, so leave it out here. */
  hideNewRound: boolean;
  /** Games on this round's cards. Two or more turn on the swap. */
  swapGames: SwapSide[];
  onSwapGames: (dropGameTagId: string, targetGameTagId: string, replacements: SwapReplacements) => Promise<void>;
  onLoadSwapPlan: (dropGameTagId: string, targetGameTagId: string) => Promise<SwapPlan>;
  /** The card style every board shows now. */
  stylePreset: string;
  onSetStyle: (stylePreset: string) => Promise<void>;
}

/**
 * The host's ways to move the night along: four icons in the corner, on screen
 * for the whole round so one nobody wins is not a dead end.
 *
 * New Round and End Night are one click, no confirm (DESIGN.md: "Never make me
 * confirm a mark, a reset, or a rejoin"). The swap is the exception: it
 * rewrites every player's card mid-round and cannot be undone, so it opens a
 * picker where the host chooses the replacements.
 */
export function HostControls({
  onNewRound,
  onEndGame,
  hostAction,
  hideNewRound,
  swapGames,
  onSwapGames,
  onLoadSwapPlan,
  stylePreset,
  onSetStyle,
}: HostControlsProps) {
  const [pending, setPending] = useState<{ drop: SwapSide; target: SwapSide } | null>(null);

  // Every ordered pair, so which game goes and which replaces it is one choice.
  const pairs = swapGames.flatMap((drop) =>
    swapGames.filter((target) => target.gameTagId !== drop.gameTagId).map((target) => ({ drop, target })),
  );

  return (
    <div className="tip-up flex gap-2">
      {pairs.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger className="icon-btn" aria-label="Swap Games"><ArrowLeftRight /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-auto">
            {pairs.map((pair) => (
              <DropdownMenuItem
                key={`${pair.drop.gameTagId}>${pair.target.gameTagId}`}
                onClick={() => setPending(pair)}
                className="whitespace-nowrap"
              >
                {pair.drop.name}
                <ArrowRight aria-label="To" />
                {pair.target.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!hideNewRound && (
        <IconButton
          icon={RefreshCw}
          label={hostAction === 'new-round' ? 'Starting…' : 'New Round'}
          busy={hostAction === 'new-round'}
          disabled={hostAction !== null}
          onClick={onNewRound}
        />
      )}
      {/* One click, no confirm: a style is cosmetic and switching back is one more click. */}
      <DropdownMenu>
        <DropdownMenuTrigger className="icon-btn" aria-label="Card Style" data-testid="host-style"><Palette /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-44">
          {CARD_PRESETS.map((preset) => (
            <DropdownMenuItem
              key={preset.id}
              onClick={() => { if (preset.id !== stylePreset) void onSetStyle(preset.id); }}
              className="justify-between"
            >
              {preset.label}
              {preset.id === stylePreset && <Check className="size-4 text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton
        icon={DoorOpen}
        label={hostAction === 'end-night' ? 'Ending…' : 'End Night'}
        busy={hostAction === 'end-night'}
        disabled={hostAction !== null}
        onClick={onEndGame}
        className="tip-left"
      />

      <SwapPicker
        pending={pending}
        onClose={() => setPending(null)}
        onLoadPlan={onLoadSwapPlan}
        onSwap={onSwapGames}
      />
    </div>
  );
}
