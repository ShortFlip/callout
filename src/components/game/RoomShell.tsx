'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RoomClient } from '@/components/game/RoomClient';
import { ServerUnreachable } from '@/components/layout/ServerUnreachable';
import { usePlayer } from '@/hooks/usePlayer';
import { createClient } from '@/lib/supabase/client';
import type { Tables } from '@/lib/supabase/types';

const ASK_AGAIN_MS = 5_000;
// Long enough for a slow server render; after it, blank is not helping.
const GIVE_UP_MS = 10_000;

interface RoomShellProps {
  /** Null when the room exists but this request's login could not read it. */
  room: Tables<'rooms'> | null;
}

/**
 * Holds the room while the server cannot read it: signed out, not approved yet,
 * or a login past its hour. PlayerProvider shows the right screen for the first
 * two. Once there is a player, renew the login here and ask the server again.
 *
 * A game already on screen stays up meanwhile: unmounting RoomClient empties
 * the store, and with it any mark or bingo that has not been saved yet.
 */
export function RoomShell({ room }: RoomShellProps) {
  const router = useRouter();
  const { player } = usePlayer();
  const playerId = player?.id;
  const [lastRoom, setLastRoom] = useState(room);
  const [gaveUp, setGaveUp] = useState(false);
  if (room && room !== lastRoom) setLastRoom(room);

  const unreadable = room === null;
  useEffect(() => {
    if (!unreadable || !playerId) return;
    let stopped = false;
    async function ask() {
      const { data } = await createClient().auth.getSession();
      if (!stopped && data.session) router.refresh();
    }
    const askLogged = () => ask().catch((err) => console.error('Could not renew the login:', err));
    void askLogged();
    const again = setInterval(askLogged, ASK_AGAIN_MS);
    const giveUp = setTimeout(() => setGaveUp(true), GIVE_UP_MS);
    return () => {
      stopped = true;
      clearInterval(again);
      clearTimeout(giveUp);
    };
  }, [unreadable, playerId, router]);

  const shown = room ?? lastRoom;
  if (shown) return <RoomClient initialRoom={shown} />;
  // Blank rather than a spinner: this normally lasts one server render.
  return gaveUp ? <ServerUnreachable /> : null;
}
