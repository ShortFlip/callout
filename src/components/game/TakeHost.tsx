'use client';

import { LoaderCircle } from 'lucide-react';
import { BTN_MAIN } from '@/lib/main-button';
import { cn } from '@/lib/utils';

/**
 * What this player may do about hosting. `over`: the host dropped out and
 * anyone may step in. `back`: this is the original host, and a friend is
 * standing in.
 */
export interface HostOffer {
  kind: 'over' | 'back';
  hostName: string | null;
  isTaking: boolean;
  onTake: () => void;
}

/**
 * Take Over / Take Back, in the place the host's own buttons sit on that
 * screen. Take Back is the quieter one: nothing is stuck while a friend hosts.
 */
export function TakeHost({ offer, compact = false }: { offer: HostOffer; compact?: boolean }) {
  const over = offer.kind === 'over';
  const name = offer.hostName ?? 'The Host';
  return (
    <div className="flex min-w-0 items-center gap-4">
      <button
        type="button"
        className={cn(BTN_MAIN, compact && 'h-10 px-5 text-[1.0625rem]', !over && 'bg-card text-foreground hover:bg-secondary')}
        onClick={offer.onTake}
        disabled={offer.isTaking}
        aria-busy={offer.isTaking || undefined}
      >
        {offer.isTaking && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />}
        {over ? 'Take Over' : 'Take Back'}
      </button>
      <span className={cn('min-w-0 truncate', over && 'text-foreground')} role="status">
        {over ? `${name} Dropped Out` : `${name} Is Hosting`}
      </span>
    </div>
  );
}
