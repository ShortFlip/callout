'use client';

import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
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

interface TakeHostProps {
  offer: HostOffer;
  /** `header` is one line beside the round number; `stack` is a full-width button under its line. */
  layout: 'header' | 'stack';
  className?: string;
}

/**
 * Take Over / Take Back, in the place the host's own buttons sit on that
 * screen. Take Back is the quieter one: nothing is stuck while a friend hosts.
 */
export function TakeHost({ offer, layout, className }: TakeHostProps) {
  const over = offer.kind === 'over';
  const name = offer.hostName ?? 'The Host';
  const label = over ? 'Take Over' : 'Take Back';
  const icon = offer.isTaking && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} />;

  const line = (
    <span
      className={cn('flex min-w-0 items-center gap-2 text-[13px] font-medium', over ? 'text-foreground' : 'text-muted-foreground')}
      role="status"
    >
      {over && <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden />}
      <span className="truncate">{over ? `${name} Dropped Out` : `${name} Is Hosting`}</span>
    </span>
  );

  return (
    <div className={cn(layout === 'header' ? 'flex min-w-0 items-center gap-2.5' : 'flex w-full flex-col items-center gap-3', className)}>
      {line}
      <Button
        size={layout === 'header' ? 'default' : 'lg'}
        variant={over ? 'default' : 'secondary'}
        className={cn(
          'gap-2 font-semibold disabled:opacity-85',
          layout === 'header' ? 'rounded-md px-3 text-[13px]' : 'h-12 w-full text-base',
        )}
        onClick={offer.onTake}
        disabled={offer.isTaking}
        aria-busy={offer.isTaking || undefined}
      >
        {icon}
        {label}
      </Button>
    </div>
  );
}
