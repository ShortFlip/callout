import { cn } from '@/lib/utils';

/**
 * The Callout logo in the theme's own two colours. The SVG is used as a mask
 * over a gradient, so a theme swap recolours it with everything else. Size it
 * with a class (size-10).
 */
export function CalloutMark({ className }: { className?: string }) {
  const mask = 'url(/callout-mark.svg) center / contain no-repeat';
  return (
    <span
      aria-hidden
      className={cn('block shrink-0', className)}
      style={{ background: 'linear-gradient(135deg, var(--primary), var(--theirs))', mask, WebkitMask: mask }}
    />
  );
}
