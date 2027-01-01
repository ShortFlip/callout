'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Crown, Loader2 } from 'lucide-react';
import { RoomCodeDisplay } from '@/components/layout/RoomCodeDisplay';
import { BrandLink, MainNav, TopBar } from '@/components/layout/TopBar';
import { BingoBoard } from '@/components/board/BingoBoard';
import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { TakeHost, type HostOffer } from '@/components/game/TakeHost';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { createClient } from '@/lib/supabase/client';
import { startFirstRound } from '@/lib/game/create-round';
import { loadCoPlayerRecords } from '@/lib/game/co-players';
import { previewSquares } from '@/lib/library/preview';
import { formatPattern } from '@/lib/achievements';
import { BTN_MAIN } from '@/lib/main-button';
import { cn } from '@/lib/utils';
import { LoadError } from '@/components/layout/LoadError';
import { retryRead } from '@/lib/utils/retry';
import { parseCardRow, parseWinPatterns } from '@/lib/card-data';
import type { Room, RoomSettings, GameStartedPayload } from '@/types/game';
import type { PresencePlayer, ConnectionState } from '@/hooks/useRealtimeRoom';
import type { CardStyles, CardTemplate } from '@/types/card';

/** One card template, retried on a flaky read. Holds no React state. */
function readTemplate(templateId: string) {
  return retryRead(async () => {
    const { data, error } = await createClient()
      .from('card_templates')
      .select('*')
      .eq('id', templateId)
      .single();
    if (error) throw error;
    return parseCardRow(data);
  });
}

interface GameLobbyProps {
  room: Room;
  currentPlayerId: string;
  presentPlayers: PresencePlayer[];
  connection: ConnectionState;
  /** Who runs the room now: the original host, or a friend standing in. */
  hostId: string;
  hostOffer: HostOffer | null;
  confirmHost: () => Promise<boolean>;
  onStartGame: (payload: Required<GameStartedPayload>) => Promise<void>;
}

export function GameLobby({
  room,
  currentPlayerId,
  presentPlayers,
  connection,
  hostId,
  hostOffer,
  confirmHost,
  onStartGame,
}: GameLobbyProps) {
  const [isStarting, setIsStarting] = useState(false);
  const isHost = currentPlayerId === hostId;
  const [template, setTemplate] = useState<CardTemplate | null>(null);
  // The preview's read failed: say so instead of pulsing forever.
  const [templateFailed, setTemplateFailed] = useState(false);
  const [crew, setCrew] = useState<Omit<SeatInfo, 'present'>[]>([]);

  // Tonight's card for the preview. Start re-reads it
  // anyway, so a card edited while everyone waits still plays as edited.
  // Also Try Again's handler, so it lives outside the effect.
  const loadTemplate = useCallback(
    (templateId: string, isCurrent: () => boolean = () => true) =>
      // State is set only in the promise callbacks: the lint rule
      // react-hooks/set-state-in-effect flags a function the effect calls that
      // sets state in its own body, even after an await.
      readTemplate(templateId).then(
        (data) => {
          if (!isCurrent()) return;
          setTemplate(data);
          setTemplateFailed(false);
        },
        (error: unknown) => {
          console.error('Failed to load the lobby card:', error);
          if (isCurrent()) setTemplateFailed(true);
        },
      ),
    [],
  );

  useEffect(() => {
    if (!room.template_id) return;
    let cancelled = false;
    void loadTemplate(room.template_id, () => !cancelled);
    return () => { cancelled = true; };
  }, [room.template_id, loadTemplate]);

  // The usual crew, so the seats show who we are waiting on. Quiet on failure:
  // the seats then show only who is here, which is what the lobby used to do.
  useEffect(() => {
    let cancelled = false;
    loadCoPlayerRecords(currentPlayerId)
      .then((records) => {
        if (cancelled) return;
        const seen = new Map<string, Omit<SeatInfo, 'present'>>();
        for (const r of records) {
          if (!seen.has(r.playerId)) {
            seen.set(r.playerId, { playerId: r.playerId, displayName: r.displayName, avatarUrl: r.avatarUrl });
          }
        }
        setCrew([...seen.values()]);
      })
      .catch((error: unknown) => console.error('Failed to load the crew for the lobby:', error));
    return () => { cancelled = true; };
  }, [currentPlayerId]);

  async function handleStartGame() {
    if (!room.template_id) {
      toast.error('This room has no card template set.');
      return;
    }
    setIsStarting(true);
    try {
      if (!(await confirmHost())) {
        setIsStarting(false);
        return;
      }
      const supabase = createClient();

      // Fetch the card template to get items, board config
      const { data: template, error: templateError } = await supabase
        .from('card_templates')
        .select('*')
        .eq('id', room.template_id)
        .single();

      if (templateError || !template) throw templateError ?? new Error('Template not found');

      // Picks up the round an earlier, half-finished press left behind.
      const payload = await startFirstRound(supabase, room.id, template, room.settings);

      // Update room status to 'playing'. Clients transition via the game_started
      // broadcast below; a client that missed it (slept tab) also picks the
      // status change up from the postgres_changes fallback in useRealtimeRoom.
      const { error: roomError } = await supabase.from('rooms').update({ status: 'playing' }).eq('id', room.id);
      if (roomError) throw roomError;

      // This tab moves onto the board, then game_started moves everyone else.
      await onStartGame(payload);
    } catch (err) {
      console.error('Failed to start game:', err);
      toast.error('Could not start the game. Try again.');
      setIsStarting(false);
    }
  }

  const seats = buildSeats(presentPlayers, crew, hostId);
  const missing = seats.filter((s) => !s.present);
  const settings = room.settings as Partial<RoomSettings> | null;
  const patterns = parseWinPatterns(settings?.winPatterns);

  const squares = useMemo(() => (template ? previewSquares(template) : []), [template]);

  return (
    <main className="fit-screen grid h-screen grid-rows-[auto_minmax(0,1fr)] gap-6 px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground">
      <TopBar left={<BrandLink />} right={<MainNav />}>
        {/* Said only when it is news: a live room needs no badge. */}
        {connection !== 'live' && <span role="status">Connecting…</span>}
      </TopBar>

      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,38rem)] gap-10">
        <section className="flex min-h-0 flex-col items-start justify-between gap-6">
          <RoomCodeDisplay code={room.join_code} />

          <ul aria-label="Players" className="flex min-h-0 max-w-full flex-wrap gap-x-6 gap-y-4 overflow-y-auto">
            {seats.map((seat) => (
              <Seat key={seat.playerId} seat={seat} isHost={seat.playerId === hostId} />
            ))}
          </ul>

          <div className="flex min-h-[3.25rem] flex-wrap items-center gap-x-6 gap-y-2">
            {isHost ? (
              <button
                type="button"
                className={BTN_MAIN}
                onClick={handleStartGame}
                disabled={isStarting || presentPlayers.length < 2}
                aria-busy={isStarting || undefined}
              >
                {isStarting && <Loader2 className="size-5 animate-spin motion-reduce:animate-none" />}
                {isStarting ? 'Starting…' : 'Start Game'}
              </button>
            ) : hostOffer ? (
              <TakeHost offer={hostOffer} />
            ) : (
              <span role="status">Waiting For The Host To Start</span>
            )}
            <span className="tabular-nums">
              {isHost && presentPlayers.length < 2
                ? 'Needs One More Player'
                : `${presentPlayers.length} Here${missing.length > 0 ? `, Waiting On ${nameList(missing)}` : ''}`}
            </span>
          </div>
        </section>

        <section aria-label="Tonight's card" className="grid min-h-0 grid-rows-[minmax(0,1fr)_2.5rem] gap-3">
          {templateFailed && room.template_id && !template ? (
            // Start re-reads the card itself, so a failed preview never blocks the night.
            <LoadError
              title="Couldn't Load The Card"
              note="The game still starts fine."
              onRetry={() => loadTemplate(room.template_id!)}
              className="w-96 place-self-center"
            />
          ) : (
            <div className="board-space">
              <div className="board-fit">
                {template ? (
                  <BingoBoard items={squares} boardSize={template.board_size} styles={(template.styles ?? {}) as CardStyles} />
                ) : (
                  <BoardSkeleton />
                )}
              </div>
            </div>
          )}
          {template && (
            <div className="flex min-w-0 items-center justify-between gap-6">
              <p className="flex min-w-0 items-center gap-2.5">
                <span className="shrink-0">Tonight&apos;s Card</span>
                <b className="truncate text-[1.75rem] font-semibold text-foreground">{template.name}</b>
              </p>
              <span className="shrink-0">
                {settings?.gameMode === 'traditional' ? 'Host Calls The Squares' : patterns.map(formatPattern).join(', ')}
              </span>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

interface SeatInfo {
  playerId: string;
  displayName: string;
  avatarUrl: string | null;
  present: boolean;
}

/**
 * Host first, then whoever is here in join order, then the rest of the usual
 * crew dimmed. Anyone new who joins gets a seat too, so the grid is "who we
 * play with" plus "who turned up", never a bare presence list.
 */
function buildSeats(present: PresencePlayer[], crew: Omit<SeatInfo, 'present'>[], hostId: string): SeatInfo[] {
  const seats = new Map<string, SeatInfo>();
  const here = [...present].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
  for (const p of here) {
    seats.set(p.playerId, { playerId: p.playerId, displayName: p.displayName, avatarUrl: p.avatarUrl, present: true });
  }
  for (const c of crew) {
    if (!seats.has(c.playerId)) seats.set(c.playerId, { ...c, present: false });
  }
  return [...seats.values()].sort((a, b) => Number(b.playerId === hostId) - Number(a.playerId === hostId));
}

function nameList(seats: SeatInfo[]): string {
  const names = seats.map((s) => s.displayName);
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

/** One person: their picture, dimmed until they are here, and a crown on the host. */
function Seat({ seat, isHost }: { seat: SeatInfo; isHost: boolean }) {
  return (
    <li className={cn('grid w-24 justify-items-center gap-2.5', !seat.present && 'opacity-45')}>
      <PlayerAvatar
        playerId={seat.playerId}
        displayName={seat.displayName}
        avatarUrl={seat.avatarUrl}
        className={cn('size-24 text-[2.5rem]', !seat.present && 'grayscale')}
      />
      <span className="flex max-w-full items-center gap-1.5 text-xl font-semibold text-foreground">
        <span className="truncate" title={seat.displayName}>{seat.displayName}</span>
        {isHost && <Crown aria-label="Host" role="img" className="size-5 shrink-0 text-primary" />}
      </span>
      {!seat.present && <span className="sr-only">Not here yet</span>}
    </li>
  );
}
