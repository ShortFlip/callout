import type { ButtonHTMLAttributes, ComponentProps } from 'react';
import Link from 'next/link';
import { LoaderCircle, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface IconProps {
  icon: LucideIcon;
  /** Read aloud and shown on hover (globals.css draws the tooltip from aria-label). */
  label: string;
  /** In the theme's colour: the page you are on, a switch that is on. */
  on?: boolean;
}

interface IconButtonProps extends IconProps, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** This button's own request is in flight: it spins and refuses clicks. */
  busy?: boolean;
}

/** An action that is a picture instead of a word. Its name is always one hover away. */
export function IconButton({ icon: Icon, label, on, busy = false, disabled, className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={busy || disabled}
      className={cn('icon-btn', on && 'is-on', className)}
      {...props}
    >
      {busy ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Icon />}
    </button>
  );
}

export function IconLink({ icon: Icon, label, on, className, ...props }: IconProps & Omit<ComponentProps<typeof Link>, 'aria-label'>) {
  return (
    <Link aria-label={label} className={cn('icon-btn', on && 'is-on', className)} {...props}>
      <Icon />
    </Link>
  );
}
