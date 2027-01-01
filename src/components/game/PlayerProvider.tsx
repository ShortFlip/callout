'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { getBrowserId, setBrowserId } from '@/lib/utils/browser-id';
import { discordProfile, takeOAuthError, type DiscordProfile } from '@/lib/auth/discord';
import { takeSignInStarted } from '@/lib/auth/sign-in';
import { usePlayerStore } from '@/stores/playerStore';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { DisplayNameDialog } from './DisplayNameDialog';
import { ProfileModal } from './ProfileModal';
import { getSavedTheme, applyTheme } from '@/lib/theme';
import { ServerUnreachable } from '@/components/layout/ServerUnreachable';
import { SignInWall } from '@/components/layout/SignInWall';
import { WaitingForApproval } from '@/components/layout/WaitingForApproval';
import { withRetry } from '@/lib/utils/retry';
import type { Player } from '@/types/player';

// Identity gates every page, so it retries briefly (~3.5 s) before admitting
// the server is unreachable, rather than the rejoin path's ~15 s.
const IDENTITY_RETRY_DELAYS_MS = [500, 1000, 2000];

// Anonymous play exists only for `npm run dev:mock` (.env.mock sets this),
// whose fake Supabase has no OAuth. Unset in every real build, so the live app
// never mints an anonymous player (decision 0007).
const ALLOW_ANONYMOUS = process.env.NEXT_PUBLIC_ALLOW_ANONYMOUS === '1';

interface PlayerProviderProps {
  children: React.ReactNode;
}

/**
 * Resolves player identity on mount and gates the app behind a display
 * name prompt if this is the user's first visit.
 *
 * Flow:
 * 1. A Discord session → resolveDiscordPlayer (by login, not by browser).
 *    No session → the SignInWall. Only the mock goes on to the anonymous
 *    steps below.
 * 2. A login Ryann has not approved yet → WaitingForApproval. The database
 *    enforces this (migration 20261231000000); the screen only explains it.
 * 3. Look up existing player record by browser_id
 * 4. If found → load into store, done
 * 5. If not found → show DisplayNameDialog → create player → load into store
 * 6. If the lookup itself failed → show ServerUnreachable with a retry. A
 *    failed read is NOT "not found": prompting a returning friend for a name
 *    would then hit the unique browser_id on insert and loop on an error.
 */
export function PlayerProvider({ children }: PlayerProviderProps) {
  const { player, setPlayer, setLoading, setLinkedAs } = usePlayerStore();
  const [needsName, setNeedsName] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [waitingAs, setWaitingAs] = useState<string | null>(null);

  useEffect(() => {
    // Restore saved theme on every page load
    applyTheme(getSavedTheme());
    initPlayer();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function initPlayer() {
    const supabase = createClient();

    // A cancelled or misconfigured Discord sign-in lands back here with error
    // params instead of a code. The exact text goes to the console (setup
    // rounds need it), the toast only speaks if this tab really left for
    // Discord, and the URL is cleaned so a reload is quiet.
    const signInStarted = takeSignInStarted();
    const oauthError = takeOAuthError(new URL(window.location.href));
    if (oauthError) {
      window.history.replaceState(window.history.state, '', oauthError.cleaned);
      console.error('Discord sign-in came back with an error:', oauthError.raw);
      if (signInStarted) toast.error(oauthError.message);
    }

    // getSession() also finishes a Discord sign-in: the browser client swaps
    // the ?code= for a session.
    let { data: { session } } = await supabase.auth.getSession();
    const discord = discordProfile(session?.user);
    if (discord) {
      await resolveDiscordPlayer(discord);
      return;
    }
    if (!ALLOW_ANONYMOUS) {
      setLoading(false);
      setNeedsSignIn(true);
      return;
    }
    if (!session) {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) {
        console.error('Anonymous sign-in failed:', error.message);
      } else {
        session = data.session;
      }
    }

    const browserId = getBrowserId();

    // Look for an existing player tied to this browser. `error` and "no row"
    // are separate answers — see step 6 above. Through an RPC because
    // browser_id and claim_code are not readable on the table (migration
    // 20261007000000): knowing your browser_id is what proves the row is yours.
    const lookup = await withRetry<Player | null>(async () => {
      const { data, error } = await supabase
        .rpc('get_my_player', { p_browser_id: browserId })
        .maybeSingle();
      if (error) {
        console.error('Failed to look up player:', error);
        return { ok: false };
      }
      return { ok: true, value: data };
    }, IDENTITY_RETRY_DELAYS_MS);

    if (!lookup.ok) {
      // isLoading stays true so no page acts on a missing player meanwhile.
      setUnreachable(true);
      return;
    }
    setUnreachable(false);
    const player = lookup.value;

    if (player) {
      setPlayer(player);
    } else {
      // First visit — stop the loading spinner and show the name prompt
      setLoading(false);
      setNeedsName(true);
    }
  }

  /**
   * Identity for a Discord session: the login, not the browser, finds the row.
   *
   * 1. Not on the friends list yet → the waiting screen. Asking is also what
   *    puts a new login on the list for Ryann to approve.
   * 2. A row whose auth_id is this login → that's you, on any PC.
   * 3. Else → a new player: ask for a name.
   */
  async function resolveDiscordPlayer(discord: DiscordProfile) {
    const supabase = createClient();
    setLinkedAs(discord.name);

    const access = await withRetry<boolean>(async () => {
      const { data, error } = await supabase.rpc('request_access');
      if (error) {
        console.error('Failed to check the friends list:', error);
        return { ok: false };
      }
      return { ok: true, value: data };
    }, IDENTITY_RETRY_DELAYS_MS);
    if (!access.ok) {
      setUnreachable(true);
      return;
    }
    if (!access.value) {
      setUnreachable(false);
      setLoading(false);
      setWaitingAs(discord.name);
      return;
    }
    setWaitingAs(null);

    // Through an RPC: browser_id and claim_code are not readable on the table
    // (migration 20261007000000).
    const byLogin = await withRetry<Player | null>(async () => {
      const { data, error } = await supabase.rpc('get_login_player').maybeSingle();
      if (error) {
        console.error('Failed to look up player by login:', error);
        return { ok: false };
      }
      return { ok: true, value: data };
    }, IDENTITY_RETRY_DELAYS_MS);
    if (!byLogin.ok) {
      setUnreachable(true);
      return;
    }
    setUnreachable(false);

    let player = byLogin.value;
    if (!player) {
      setLoading(false);
      setNeedsName(true);
      return;
    }

    // Keep this browser pointed at the row too, so the anonymous fallback and
    // the Rejoin chip agree with the login if the session is ever lost.
    if (player.browser_id !== getBrowserId()) setBrowserId(player.browser_id);

    // Linked players always wear their Discord avatar (his call: uniform with
    // Discord). Refreshed on each load from the last sign-in's metadata.
    if (discord.avatarUrl && discord.avatarUrl !== player.avatar_url) {
      const { error } = await supabase
        .from('players')
        .update({ avatar_url: discord.avatarUrl })
        .eq('id', player.id);
      if (error) console.error('Failed to sync Discord avatar:', error);
      else player = { ...player, avatar_url: discord.avatarUrl };
    }
    setPlayer(player);
  }

  async function handleNameSubmit(displayName: string) {
    const supabase = createClient();

    // Get auth_id from the session we created in initPlayer
    const { data: { session } } = await supabase.auth.getSession();

    // A new Discord player may be on a browser whose browser_id another
    // player's row already holds (unique), so give them a fresh one.
    let browserId = getBrowserId();
    if (discordProfile(session?.user)) {
      browserId = crypto.randomUUID();
      setBrowserId(browserId);
    }

    // No .select() on the insert: returning '*' would need SELECT on
    // browser_id and claim_code, which the table no longer grants. The new row
    // (with the claim code its trigger filled) comes back through the RPC.
    const { error } = await supabase
      .from('players')
      .insert({
        browser_id: browserId,
        auth_id: session?.user.id ?? null,
        display_name: displayName,
      });

    if (error) throw error; // caught by DisplayNameDialog and shown to user

    const { data: player, error: readError } = await supabase
      .rpc('get_my_player', { p_browser_id: browserId })
      .single();

    if (readError) throw readError;

    setPlayer(player);
    setNeedsName(false);
  }

  // Replaces the page rather than overlaying it: every page below needs a
  // player, and none of them has anything useful to show without one.
  if (unreachable) return <ServerUnreachable onRetry={initPlayer} />;
  if (needsSignIn) return <SignInWall />;
  if (waitingAs) return <WaitingForApproval name={waitingAs} onCheck={initPlayer} />;

  return (
    <>
      <DisplayNameDialog
        open={needsName}
        onSubmit={handleNameSubmit}
      />
      <ProfileModal open={profileOpen} onOpenChange={setProfileOpen} />

      {/* Floating profile button — top-right on every page */}
      {player && (
        <button
          onClick={() => setProfileOpen(true)}
          className="profile-button fixed top-3 right-4 z-40 cursor-pointer rounded-full ring-2 ring-transparent transition-shadow duration-150 outline-none hover:ring-muted-foreground focus-visible:ring-foreground"
          aria-label="Edit profile"
        >
          <PlayerAvatar
            playerId={player.id}
            displayName={player.display_name}
            avatarUrl={player.avatar_url}
            size="sm"
          />
        </button>
      )}

      {children}
    </>
  );
}
