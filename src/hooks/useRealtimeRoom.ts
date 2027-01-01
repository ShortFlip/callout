'use client';

import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { enterRound } from '@/lib/game/enter-round';
import { parseMarks } from '@/lib/card-data';
import { loadGamePlayers } from '@/lib/game/game-players';
import { useGameStore } from '@/stores/gameStore';
import { enqueuePending, pendingKey, shouldFlushPending, type PendingBroadcast } from '@/lib/realtime/pending-key';
import { CATCH_UP_INTERVAL_MS } from '@/lib/realtime/catch-up';
import { createChannelDropper, createDropSignal, type DropSignal } from '@/lib/realtime/drop-channel';
import type { Player } from '@/types/player';
import type { WinPattern, GameStartedPayload } from '@/types/game';

export interface PresencePlayer {
  playerId: string;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string;
}

/**
 * Connection truth for the room channel. `connecting` is the first attempt,
 * `reconnecting` is every attempt after a drop — the UI distinguishes them so a
 * first load can show a skeleton while a mid-game drop shows the amber bar.
 */
export type ConnectionState = 'connecting' | 'live' | 'reconnecting';

interface ItemCalledPayload {
  gameId?: string;
  callsMade: number;
}

// `gameId` is optional only so a tab still running the previous build keeps
// working; current senders always include it. It lets a receiver drop a
// broadcast that was queued during a drop and flushed after the round moved on.
interface BingoConfirmedPayload {
  gameId?: string;
  playerId: string;
  displayName: string;
  pattern: WinPattern;
  finishPosition?: number;
}

// A winner took their win back: their marks no longer make a pattern.
interface BingoRetractedPayload {
  gameId?: string;
  playerId: string;
}

interface MarkUpdatedPayload {
  gameId?: string;
  playerId: string;
  marks: number[];
}

// How long a games INSERT waits for the game_started broadcast before this tab
// bootstraps the new round from the DB itself. The broadcast is the fast path
// and carries the same data; this only catches the tab that missed it.
const INSERT_FALLBACK_MS = 1500;

// Resubscribe backoff after a dropped channel: 1 s, 2 s, 4 s, then 8 s forever.
// Short enough that a blip is invisible, capped so a long outage neither hammers
// the server nor leaves the player waiting a minute once the network returns.
const BACKOFF_MS = [1000, 2000, 4000, 8000];

/**
 * Unified Realtime hook — handles both lobby presence and in-game events.
 *
 * Uses `self: true` in broadcast config so the host also receives the
 * game_started event they broadcast, allowing uniform state initialization.
 */
export function useRealtimeRoom(
  roomCode: string,
  // Room UUID — needed to filter the postgres_changes subscriptions below.
  roomId: string,
  player: Player | null,
  // Fired when the room's lifecycle changes: the room_closed broadcast, or the
  // postgres_changes fallback seeing rooms.status change. Kept in a ref so a new
  // callback identity doesn't tear down and resubscribe the channel.
  onRoomClosed?: () => void,
  // Fired when the room has a newer round than the one in the store (a games
  // INSERT we never got game_started for, or a reconnect that finds one).
  // RoomClient answers by re-running its DB bootstrap. Ref'd like onRoomClosed.
  onRoundChanged?: () => void,
  // Fired with the host's new card style: the style_changed broadcast, or the
  // postgres_changes fallback seeing rooms.settings.stylePreset change (a tab
  // that missed the broadcast). Ref'd like onRoomClosed.
  onStyleChanged?: (stylePreset: string) => void,
  // rooms.status as the page last rendered it. The catch-up read below runs
  // only while it is 'playing': no boards in the lobby, none after the night.
  roomStatus?: string,
  // Fired when the room may have changed hands: host_changed, any rooms UPDATE,
  // and every SUBSCRIBED. RoomClient rereads who is hosting. Ref'd likewise.
  onHostChanged?: () => void,
) {
  const [presentPlayers, setPresentPlayers] = useState<PresencePlayer[]>([]);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  // The channel with its drop signal: every send goes through both, or it can wait forever.
  const channelRef = useRef<{ channel: RealtimeChannel; signal: DropSignal } | null>(null);
  const onRoomClosedRef = useRef(onRoomClosed);
  const onRoundChangedRef = useRef(onRoundChanged);
  const onStyleChangedRef = useRef(onStyleChanged);
  const onHostChangedRef = useRef(onHostChanged);
  // Survives resubscribes on purpose: the whole point is to outlive the channel
  // that failed to send.
  const pendingRef = useRef<PendingBroadcast[]>([]);
  // Last rooms.status we acted on, so a duplicate UPDATE (or one that merely
  // touched another column) doesn't trigger a redundant refresh.
  const lastRoomStatusRef = useRef<string | null>(null);
  // When this tab last applied a live mark_updated / heard a bingo_retracted,
  // per player. The catch-up read checks these so a DB row that lags a
  // broadcast never rewinds it (see lib/realtime/catch-up.ts). Refs, not
  // state: they are read at the moment a read lands, never rendered.
  const markHeardAtRef = useRef<Map<string, number>>(new Map());
  const retractHeardAtRef = useRef<Map<string, number>>(new Map());
  // The round the two maps above belong to, so a new round starts them empty.
  const heardForGameRef = useRef<string | null>(null);
  useEffect(() => {
    onRoomClosedRef.current = onRoomClosed;
  }, [onRoomClosed]);
  useEffect(() => {
    onRoundChangedRef.current = onRoundChanged;
  }, [onRoundChanged]);
  useEffect(() => {
    onStyleChangedRef.current = onStyleChanged;
  }, [onStyleChanged]);
  useEffect(() => {
    onHostChangedRef.current = onHostChanged;
  }, [onHostChanged]);
  // The status the page rendered, readable from inside the channel callbacks
  // without resubscribing when it changes.
  const roomStatusRef = useRef(roomStatus);
  useEffect(() => {
    roomStatusRef.current = roomStatus;
  }, [roomStatus]);

  const { setCalledCount, addWinner } = useGameStore();

  useEffect(() => {
    if (!player) return;
    const self = player;

    const supabase = createClient();
    // Guards every async continuation: after unmount nothing may resubscribe,
    // set state, or leave a timer running.
    let cancelled = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const insertTimers = new Set<ReturnType<typeof setTimeout>>();
    const dropChannel = createChannelDropper<RealtimeChannel>((ch) => supabase.removeChannel(ch));

    /**
     * Has the night moved past a round start that never went out? A friend may
     * have taken over and started the next round while this tab was away. An
     * unreadable answer sends it: receivers ignore a round older than theirs.
     */
    async function isReplaced(start: PendingBroadcast): Promise<boolean> {
      const { data, error } = await supabase
        .from('games')
        .select('id')
        .eq('room_id', roomId)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) console.error('Failed to check a queued round start:', error);
      return !!data && data.id !== start.payload.gameId;
    }

    /**
     * Send everything that failed while we were down, oldest first. Stops at
     * the first failure so order is kept and the rest wait for the next
     * SUBSCRIBED. Anything for a round we have since left is dropped — a
     * receiver would ignore it anyway — but a queued game_started for a round
     * newer than ours goes out (shouldFlushPending), or the room never starts.
     */
    async function flushPending(channel: RealtimeChannel, signal: DropSignal) {
      while (pendingRef.current.length > 0 && !cancelled) {
        const next = pendingRef.current[0];
        if (!shouldFlushPending(next, useGameStore.getState()) || (next.event === 'game_started' && await isReplaced(next))) {
          pendingRef.current = pendingRef.current.filter((p) => p !== next);
          continue;
        }
        const result = await signal.orDropped(channel.send({ type: 'broadcast', event: next.event, payload: next.payload }));
        if (result !== 'ok') return;
        // By identity: a newer copy may have replaced this key meanwhile.
        pendingRef.current = pendingRef.current.filter((p) => p !== next);
      }
    }

    /**
     * SUBSCRIBED with no round in the store: the lobby, a cold Game Over, or a
     * rejoin still restoring. A round may have started while our socket was
     * down, and both its game_started and the games INSERT are gone, so the
     * DB is the only place left that knows. Same answers as the live paths: a
     * room status the page did not render re-renders it (room_closed), and a
     * room still playing asks for the round restore, which no-ops once the
     * store holds the latest round.
     */
    async function catchUpWithoutRound() {
      const { data: room, error } = await supabase
        .from('rooms')
        .select('status')
        .eq('id', roomId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // Logged only: the next SUBSCRIBED (or the postgres_changes listener)
        // gets another chance, and a toast here would fire on every reconnect.
        console.error('Failed to check the room after reconnecting:', error);
        return;
      }
      const status = room?.status;
      if (!status) return;
      // undefined: the caller rendered no status, so there is nothing to compare.
      if (roomStatusRef.current !== undefined && status !== roomStatusRef.current) {
        lastRoomStatusRef.current = status;
        onRoomClosedRef.current?.();
        return;
      }
      if (status === 'playing') onRoundChangedRef.current?.();
    }

    function subscribe(): { channel: RealtimeChannel; signal: DropSignal } {
      const signal = createDropSignal();
      const channel = supabase.channel(`room:${roomCode}`, {
        config: {
          // private: the server checks the friends list on joining (migration
          // 20261231000000). Without it anyone could send game events.
          private: true,
          // self: true so the broadcaster also receives their own game events.
          // ack: true so send() resolves 'ok' only once the server has the
          // message; without it a send on a half-dead socket reports 'ok' and
          // a bingo can vanish without ever reaching the retry queue.
          broadcast: { self: true, ack: true },
          presence: { key: self.id },
        },
      });

      channel
        // ── Presence (lobby player list) ────────────────────────────────────
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState<PresencePlayer>();
          const present = Object.values(state).flat();
          setPresentPlayers(present);

          // Anyone here who has no entry in the store yet gets an unsynced
          // placeholder, so the rail can show them as "syncing" rather than
          // pretending they are on 0/25 (DESIGN.md, Partial state).
          // addPlaceholders, never setOthers: presence must not touch a board
          // that has already synced.
          const store = useGameStore.getState();
          if (!store.gameId) return;
          const missing = present.filter(
            (p) => p.playerId !== self.id && !store.others[p.playerId],
          );
          if (missing.length === 0) return;
          store.addPlaceholders(
            missing.map((p) => ({
              playerId: p.playerId,
              displayName: p.displayName,
              avatarUrl: p.avatarUrl,
              card: [],
              marks: [],
              won: false,
              finishPosition: null,
              synced: false,
            })),
          );
        })

        // ── Game events ─────────────────────────────────────────────────────
        .on('broadcast', { event: 'game_started' }, async ({ payload }: { payload: GameStartedPayload }) => {
          await enterRound(supabase, payload, self.id);
        })

        .on('broadcast', { event: 'item_called' }, ({ payload }: { payload: ItemCalledPayload }) => {
          const store = useGameStore.getState();
          if (payload.gameId && payload.gameId !== store.gameId) return;
          // Never rewind: a call queued through a drop can arrive after a
          // stand-in has called further.
          if (typeof payload.callsMade !== 'number' || payload.callsMade <= store.calledCount) return;
          setCalledCount(payload.callsMade);
        })

        .on('broadcast', { event: 'bingo_confirmed' }, ({ payload }: { payload: BingoConfirmedPayload }) => {
          if (payload.gameId && payload.gameId !== useGameStore.getState().gameId) return;
          addWinner({
            playerId: payload.playerId,
            displayName: payload.displayName,
            pattern: payload.pattern,
            finishPosition: payload.finishPosition,
          });
        })

        // A win taken back (an early bingo that backed off). removeWinner is
        // idempotent, so the retracting tab's own echo is a no-op; later
        // winners move up a place, and the banner/gold clear once none remain.
        .on('broadcast', { event: 'bingo_retracted' }, ({ payload }: { payload: BingoRetractedPayload }) => {
          if (payload.gameId && payload.gameId !== useGameStore.getState().gameId) return;
          retractHeardAtRef.current.set(payload.playerId, Date.now());
          const store = useGameStore.getState();
          store.removeWinner(payload.playerId);
          // My win taken back from another tab of mine: a later real win on
          // this tab must be free to auto-claim again.
          if (payload.playerId === self.id) store.setHasClaimed(false);
        })

        .on('broadcast', { event: 'mark_updated' }, ({ payload }: { payload: MarkUpdatedPayload }) => {
          // Our own marks already live in myMarks; echoing them into `others`
          // would double-render us in the rail.
          if (payload.playerId === self.id) return;
          if (payload.gameId && payload.gameId !== useGameStore.getState().gameId) return;
          // DEV-only: lets the live gate stage a tab that silently misses
          // mark broadcasts, so the catch-up read is what has to deliver them.
          // The NODE_ENV check is inlined at build time, so production drops it.
          if (
            process.env.NODE_ENV !== 'production'
            && (window as unknown as { __calloutDropMarks?: boolean }).__calloutDropMarks
          ) return;
          // Ignored rather than read as an empty board: the catch-up read has the real marks.
          if (!Array.isArray(payload.marks)) return;
          markHeardAtRef.current.set(payload.playerId, Date.now());
          useGameStore.getState().setOtherMarks(payload.playerId, parseMarks(payload.marks));
        })

        // The host swapped one game's unmarked squares for another's on every
        // card. The new cards are already in game_players.card_data, so this
        // just rereads them — mine and everyone else's.
        .on('broadcast', { event: 'cards_swapped' }, async ({ payload }: { payload: { gameId?: string } }) => {
          const { gameId } = useGameStore.getState();
          if (!gameId || (payload.gameId && payload.gameId !== gameId)) return;
          await loadGamePlayers(supabase, gameId, self.id, { includeMyCard: true });
        })

        // The host switched the card style for the night. Boards redraw in place;
        // cards and marks are untouched.
        .on('broadcast', { event: 'style_changed' }, ({ payload }: { payload: { stylePreset?: unknown } }) => {
          if (typeof payload.stylePreset === 'string') onStyleChangedRef.current?.(payload.stylePreset);
        })

        // Someone took the room over, or the host took it back. No payload to
        // trust: the listener rereads the room.
        .on('broadcast', { event: 'host_changed' }, () => {
          onHostChangedRef.current?.();
        })

        // Host ended the game night — rooms.status is now 'finished' in the DB,
        // so clients re-render the server component to reach the GameOver screen.
        .on('broadcast', { event: 'room_closed' }, () => {
          onRoomClosedRef.current?.();
        })

        // ── postgres_changes fallback ───────────────────────────────────────
        // Broadcasts are fire-and-forget: a tab that was asleep or briefly
        // disconnected never sees them. These DB subscriptions replay the
        // pieces of state that actually matter (room lifecycle, call progress,
        // a new round) so such a client self-heals instead of sitting on a
        // stale screen. Boards and winners are replayed by loadGamePlayers.
        // Both handlers are idempotent and dedupe against current state, so a
        // client that DID get the broadcast does nothing extra here.
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
          ({ new: row }: { new: { status?: string; settings?: { stylePreset?: unknown } } }) => {
            // Any room change may be a handover whose broadcast we missed.
            onHostChangedRef.current?.();
            // A Style switch this tab's broadcast missed. Idempotent: RoomClient
            // ignores a preset it already shows.
            const stylePreset = row?.settings?.stylePreset;
            if (typeof stylePreset === 'string') onStyleChangedRef.current?.(stylePreset);
            const status = row?.status;
            if (!status || status === lastRoomStatusRef.current) return;
            lastRoomStatusRef.current = status;
            // Same handler as room_closed: re-render the server component so the
            // right screen (lobby / board / game over) is chosen from the new status.
            onRoomClosedRef.current?.();
          },
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'games', filter: `room_id=eq.${roomId}` },
          ({ new: row }: { new: { id?: string; calls_made?: number } }) => {
            const store = useGameStore.getState();
            // Ignore rows for a different round than the one we're rendering.
            if (!row?.id || row.id !== store.gameId) return;
            if (typeof row.calls_made !== 'number') return;
            // Never rewind: the broadcast may already have moved us further along.
            if (row.calls_made <= store.calledCount) return;
            store.setCalledCount(row.calls_made);
          },
        )
        // A new round is an INSERT, which the UPDATE listener above never sees.
        // Give the game_started broadcast a moment to land; if it hasn't, this
        // tab missed it and bootstraps the round from the DB instead.
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'games', filter: `room_id=eq.${roomId}` },
          ({ new: row }: { new: { id?: string } }) => {
            const newId = row?.id;
            if (!newId) return;
            const timer = setTimeout(() => {
              insertTimers.delete(timer);
              if (cancelled || useGameStore.getState().gameId === newId) return;
              onRoundChangedRef.current?.();
            }, INSERT_FALLBACK_MS);
            insertTimers.add(timer);
          },
        )

        .subscribe(async (status) => {
          if (cancelled) return;

          if (status === 'SUBSCRIBED') {
            attempt = 0; // a good connection clears the backoff ladder
            setConnection('live');
            // A handover while we were down was announced to nobody here.
            onHostChangedRef.current?.();
            await channel.track({
              playerId: self.id,
              displayName: self.display_name,
              avatarUrl: self.avatar_url ?? null,
              joinedAt: new Date().toISOString(),
            });
            // What we failed to say while down goes out first — a bingo claimed
            // mid-drop is announced now rather than never.
            await flushPending(channel, signal);
            if (cancelled) return;
            // Anything we missed while the socket was down is in the DB.
            const { gameId } = useGameStore.getState();
            if (!gameId) {
              await catchUpWithoutRound();
              return;
            }
            // A round started while we were away replaces this one entirely;
            // reloading the old round's boards would leave us marking a dead row.
            const { data: latest, error: latestError } = await supabase
              .from('games')
              .select('id, calls_made')
              .eq('room_id', roomId)
              .order('started_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (cancelled) return;
            if (latestError) console.error('Failed to check for a newer round:', latestError);
            if (latest && latest.id !== gameId) {
              onRoundChangedRef.current?.();
              return;
            }
            // Calls made while we were down, so a returning host carries on
            // from the last one.
            if (latest && latest.calls_made > useGameStore.getState().calledCount) setCalledCount(latest.calls_made);
            // includeMyCard: a cards_swapped broadcast sent while we were
            // down only lives in card_data now.
            await loadGamePlayers(supabase, gameId, self.id, { includeMyCard: true });
            return;
          }

          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            // Drop the dead channel outright: Supabase does not revive an
            // errored channel on its own, and holding it leaks the socket.
            // Removing it fires this callback again with CLOSED, so only the
            // first report per channel tears down and schedules a retry.
            if (!dropChannel(channel)) return;
            setConnection('reconnecting');
            if (channelRef.current?.channel === channel) channelRef.current = null;
            // After the ref is cleared, so what these sends queue waits for the next channel.
            signal.fire();
            const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
            attempt++;
            retryTimer = setTimeout(() => {
              if (cancelled) return;
              channelRef.current = subscribe();
            }, delay);
          }
        });

      return { channel, signal };
    }

    channelRef.current = subscribe();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      for (const timer of insertTimers) clearTimeout(timer);
      if (channelRef.current) supabase.removeChannel(channelRef.current.channel);
      channelRef.current = null;
    };
    // Only re-subscribe on identity changes; the store setters and the
    // onRoomClosed callback are read through refs/getState on purpose.
  }, [roomCode, roomId, player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Catch-up read ─────────────────────────────────────────────────────────
  // Other players' marks reach this tab only as mark_updated broadcasts, which
  // are fire-and-forget: a throttled background tab or a half-dead socket that
  // never raises CHANNEL_ERROR misses them, and the rail then shows a friend's
  // board without marks they can see until someone refreshes (game night
  // 2026-10-02). Every tab already writes its own marks to game_players, so
  // while a round is live this rereads those rows on a short interval and the
  // moment the tab wakes up. game_players is deliberately not in the realtime
  // publication; one small select every few seconds is cheaper than that.
  const liveGameId = useGameStore((s) => s.gameId);
  useEffect(() => {
    if (!player || !liveGameId || roomStatus !== 'playing') return;
    const selfId = player.id;
    const gameId = liveGameId;
    const supabase = createClient();
    if (heardForGameRef.current !== gameId) {
      heardForGameRef.current = gameId;
      markHeardAtRef.current.clear();
      retractHeardAtRef.current.clear();
    }
    let stopped = false;
    // One read at a time: a slow read is not stacked on by the next tick (or
    // by focus and visibilitychange, which usually fire together).
    let inFlight = false;

    async function catchUp() {
      if (stopped || inFlight) return;
      if (useGameStore.getState().gameId !== gameId) return;
      inFlight = true;
      try {
        // quiet: a failed read only logs. A toast every few seconds on a bad
        // connection would be spam, and the next tick simply tries again.
        // Never includeMyCard: that is for swaps, and my own marks stay mine.
        await loadGamePlayers(supabase, gameId, selfId, {
          quiet: true,
          catchUp: {
            startedAt: Date.now(),
            markHeardAt: markHeardAtRef.current,
            retractHeardAt: retractHeardAtRef.current,
          },
        });
      } catch (err) {
        console.error('Catch-up read failed:', err);
      } finally {
        inFlight = false;
      }
    }

    const timer = setInterval(() => void catchUp(), CATCH_UP_INTERVAL_MS);
    // A hidden tab's timers are throttled to a minute or more, so coming back
    // to it (or back online) reads at once instead of waiting for a tick.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void catchUp();
    };
    const onWake = () => void catchUp();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [liveGameId, roomStatus, player?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Send a broadcast event to the room channel. Never silently drops: with no
   * channel (mid-backoff), no server ack or a drop while waiting for one, the event is queued and flushed on
   * the next SUBSCRIBED.
   */
  async function broadcast(event: string, payload: Record<string, unknown>): Promise<void> {
    const key = pendingKey(event, payload);
    const enqueue = () => {
      // Replace an older copy under the same key rather than stacking them.
      pendingRef.current = enqueuePending(pendingRef.current, event, payload);
    };
    const live = channelRef.current;
    if (!live) {
      enqueue();
      return;
    }
    const result = await live.signal.orDropped(live.channel.send({ type: 'broadcast', event, payload }));
    if (result !== 'ok') {
      enqueue();
      return;
    }
    // A queued older copy is now stale; flushing it later would rewind marks.
    pendingRef.current = pendingRef.current.filter((p) => p.key !== key);
  }

  return {
    presentPlayers,
    connection,
    broadcast,
  };
}
