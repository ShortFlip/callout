'use client';

import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { forgetBrowserId } from '@/lib/utils/browser-id';
import { clearLastRoom } from '@/lib/utils/last-room';

/** Set while this tab is away at Discord, so a link alone can't claim a sign-in failed. */
const STARTED_KEY = 'callout:signing-in';

function markSignInStarted(): void {
  try {
    sessionStorage.setItem(STARTED_KEY, '1');
  } catch {
    // Blocked storage only costs the toast after a failed sign-in.
  }
}

/** Whether this tab had left for Discord. Answers true once, then forgets. */
export function takeSignInStarted(): boolean {
  try {
    const started = sessionStorage.getItem(STARTED_KEY) !== null;
    sessionStorage.removeItem(STARTED_KEY);
    return started;
  } catch {
    return false;
  }
}

/**
 * Leave for Discord and come back to this same page. PlayerProvider finishes
 * the sign-in on return (the browser client swaps ?code= for a session) and
 * finds or links the player. Resolves only on failure, with the toast already
 * shown; on success the browser is navigating away.
 *
 * Kept apart from discord.ts so that file stays pure and testable without a
 * Supabase client.
 */
export async function signInWithDiscord(): Promise<void> {
  markSignInStarted();
  const { error } = await createClient().auth.signInWithOAuth({
    provider: 'discord',
    options: { redirectTo: window.location.href },
  });
  if (error) {
    takeSignInStarted();
    console.error('Discord sign-in failed:', error);
    toast.error(`Discord sign-in failed: ${error.message}`);
  }
}

/**
 * Sign this browser out and go back to the sign-in wall. Returns only on
 * failure, with the toast already shown.
 *
 * `local`, because Supabase's default signs the player out on every PC. The
 * card draft stays: it opens only for the player who made it.
 */
export async function signOut(): Promise<void> {
  const supabase = createClient();
  try {
    // The login is dropped from this browser before the server is told, so an
    // error here usually means only that the server didn't hear. Look and see.
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) console.error('Sign-out reported:', error);
    const { data } = await supabase.auth.getSession();
    if (data.session) throw error ?? new Error('still signed in');
  } catch (error) {
    console.error('Sign-out failed:', error);
    toast.error('Could not sign out. Try again.');
    return;
  }
  forgetBrowserId();
  clearLastRoom();
  // A full load, not a route change: every store still holds the old player.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/');
}
