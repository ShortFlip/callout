'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { History, LibraryBig, Plus, Trophy } from 'lucide-react';
import { CalloutMark } from '@/components/layout/CalloutMark';
import { IconLink } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils';

/** The logo and the name, on every screen. */
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <span className={cn('flex items-center gap-3 font-semibold leading-none whitespace-nowrap text-foreground', large ? 'text-4xl' : 'text-[1.75rem]')}>
      <CalloutMark className={large ? 'size-12' : 'size-10'} />
      Callout
    </span>
  );
}

interface TopBarProps {
  left: ReactNode;
  children?: ReactNode;
  right: ReactNode;
}

/**
 * The top line of every rebuilt screen. The last slot on the right is left
 * open for your own picture, which PlayerProvider pins there app-wide.
 */
export function TopBar({ left, children, right }: TopBarProps) {
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-6">
      <div className="flex min-w-0 items-center gap-6">{left}</div>
      <div className="flex min-w-0 items-center justify-center">{children}</div>
      <div className="flex items-center gap-2 justify-self-end pr-12">{right}</div>
    </header>
  );
}

/** Where to go when you are not in a round. The page you are on is in your color. */
export function MainNav() {
  const path = usePathname();
  const here = (href: string) => ({ href, on: path === href, 'aria-current': path === href ? ('page' as const) : undefined });
  return (
    <nav className="flex gap-2" aria-label="Main">
      <IconLink href="/library?new" icon={Plus} label="New Card" />
      <IconLink {...here('/library')} icon={LibraryBig} label="Library" />
      <IconLink {...here('/leaderboard')} icon={Trophy} label="Leaderboard" />
      <IconLink {...here('/history')} icon={History} label="History" />
    </nav>
  );
}

/** The logo as a way home. */
export function BrandLink({ large }: { large?: boolean }) {
  return (
    <Link href="/" aria-label="Callout Home" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Brand large={large} />
    </Link>
  );
}
