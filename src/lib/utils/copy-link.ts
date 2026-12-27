import { toast } from 'sonner';

/**
 * Copy the current room URL (the normal way people join is a pasted link),
 * telling the player what happened either way.
 *
 * `navigator.clipboard` is unavailable on insecure origins and can be denied
 * by permissions policy, so the failure path is a real path, not paranoia:
 * we surface the link itself in a toast so it can still be selected by hand.
 */
export async function copyLink(): Promise<boolean> {
  const link = window.location.href;
  try {
    await navigator.clipboard.writeText(link);
    toast.success('Link Copied');
    return true;
  } catch {
    // No error toast — the link IS the fallback. Showing it is more useful
    // than telling someone their browser said no.
    toast(link);
    return false;
  }
}
