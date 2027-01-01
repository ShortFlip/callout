'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import type { ConnectionState, PresencePlayer } from '@/hooks/useRealtimeRoom';
import type { Room } from '@/types/game';

/** How long the host must be missing before anyone is offered their place. */
export const HOST_GONE_MS = 60_000;

/** Longer than the socket takes to notice it died (a 25 s heartbeat). */
const AFTER_SLEEP_MS = 30_000;

/** A host click waits on this read, so a dead connection must not hold it long. */
const HOST_READ_TIMEOUT_MS = 3_000;

/** Host clicks this soon after taking over are the tail of a double-click. */
const DOUBLE_CLICK_MS = 1_000;

interface RoomHost {
  id: string;
  /** Null until the first read lands; the page only carries ids. */
  name: string | null;
}

/**
 * Who runs the room right now: the friend standing in, or else the original
 * host. `rooms.host_id` never changes (the card and history stay the host's);
 * `acting_host_id` is the stand-in.
 *
 * Every hint that it changed (broadcast, rooms UPDATE, reconnect) leads to a
 * reread, never to trusting the hint's own value, so a late or repeated
 * message cannot put an old host back.
 */
export function useRoomHost(room: Room, playerId: string | undefined) {
  const [host, setHost] = useState<RoomHost>({ id: room.acting_host_id ?? room.host_id, name: null });
  const [isTaking, setIsTaking] = useState(false);
  // Reads are numbered as they start; an answer older than the one on screen is
  // dropped, so a slow read cannot undo a takeover. Counting answers, not
  // starts, means a newer read that fails never throws away a good one.
  const started = useRef(0);
  const shown = useRef(0);
  const tookAt = useRef(0);

  const refreshHost = useCallback(async (): Promise<RoomHost | null> => {
    const mine = ++started.current;
    const { data, error } = await createClient()
      .from('rooms')
      .select('host_id, acting_host_id, host:players!rooms_host_id_fkey(display_name), acting:players!rooms_acting_host_id_fkey(display_name)')
      .eq('id', room.id)
      .abortSignal(AbortSignal.timeout(HOST_READ_TIMEOUT_MS))
      .maybeSingle();
    if (error || !data) {
      if (error) console.error('Failed to read who is hosting:', error);
      return null;
    }
    const found = data.acting_host_id
      ? { id: data.acting_host_id, name: data.acting?.display_name ?? null }
      : { id: data.host_id, name: data.host?.display_name ?? null };
    if (mine > shown.current) {
      shown.current = mine;
      setHost(found);
    }
    return found;
  }, [room.id]);

  /**
   * Asked before every host action, so a tab that missed the handover says so
   * instead of starting a second round. An unreadable answer lets the action
   * through: its own write reports the outage, in its own words.
   *
   * End Night, Start and Play Again appear right where Take Over was, so the
   * second half of a double-click is dropped here without a word.
   */
  const confirmHost = useCallback(async (): Promise<boolean> => {
    if (Date.now() - tookAt.current < DOUBLE_CLICK_MS) return false;
    const now = await refreshHost();
    if (!now || now.id === playerId) return true;
    toast.info(`${now.name ?? 'Someone else'} is hosting now.`);
    return false;
  }, [refreshHost, playerId]);

  /** Take the room over, or back. True when it is now mine. */
  async function takeHost(): Promise<boolean> {
    if (!playerId || isTaking) return false;
    setIsTaking(true);
    try {
      const { data, error } = await createClient().rpc('take_host', { p_room_id: room.id, p_expected_host: host.id });
      if (error) throw error;
      if (data === playerId) {
        shown.current = ++started.current; // reads from before this are out of date
        tookAt.current = Date.now();
        setHost({ id: playerId, name: null });
        return true;
      }
      const now = await refreshHost();
      toast.info(`${now?.name ?? 'Someone else'} is hosting now.`);
      return false;
    } catch (err) {
      console.error('Failed to take over the room:', err);
      toast.error("Couldn't take over. Try again.");
      return false;
    } finally {
      setIsTaking(false);
    }
  }

  return { host, isTaking, refreshHost, confirmHost, takeHost };
}

/**
 * True once the host has been missing from the room for a full minute, as far
 * as this tab can tell. A tab that is itself reconnecting, or has not heard
 * who is here yet, knows nothing and never says so; its minute starts over.
 */
export function useHostGone(
  hostId: string,
  playerId: string | undefined,
  presentPlayers: PresencePlayer[],
  connection: ConnectionState,
): boolean {
  const here = (id: string | undefined) => presentPlayers.some((p) => p.playerId === id);
  const missing = connection === 'live' && hostId !== playerId && here(playerId) && !here(hostId);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!missing) return;
    const since = Date.now();
    let timer = setTimeout(() => {
      // Far overdue means this PC slept, and may still think a dead connection
      // is live. Give it time to find out before offering the room.
      if (Date.now() - since > HOST_GONE_MS + 5_000) timer = setTimeout(() => setWaited(true), AFTER_SLEEP_MS);
      else setWaited(true);
    }, HOST_GONE_MS);
    return () => {
      clearTimeout(timer);
      setWaited(false);
    };
  }, [missing, hostId]);
  return missing && waited;
}
