'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link as LinkIcon, LoaderCircle, Volume2, VolumeX } from 'lucide-react';
import { BingoBoard } from '@/components/board/BingoBoard';
import { BoardLegend } from '@/components/board/BoardLegend';
import { BrandLink, TopBar } from '@/components/layout/TopBar';
import { IconButton } from '@/components/ui/icon-button';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { WinBanner } from './WinBanner';
import { HostControls, type HostAction } from './HostControls';
import { TakeHost, type HostOffer } from './TakeHost';
import { CallerPanel } from './CallerPanel';
import { CalledItems } from './CalledItems';
import { RailCard } from './RailCard';
import { GameSkeleton } from './GameSkeleton';
import { useGameStore, type OtherPlayer } from '@/stores/gameStore';
import { useGameState } from '@/hooks/useGameState';
import { usePlayer } from '@/hooks/usePlayer';
import { useDevState } from '@/lib/dev-state';
import { cardLegend, squareGame } from '@/lib/library/legend';
import { gamesOnCards, type SwapPlan, type SwapReplacements } from '@/lib/game/swap-games';
import { bestLine, bestLineLabel, freeIndexOf, winCells } from '@/lib/game/win-detection';
import { GAME_COLUMNS, GAME_FRAME } from '@/lib/game/frame';
import { BTN_MAIN } from '@/lib/main-button';
import { copyLink } from '@/lib/utils/copy-link';
import { playMark, playRoundStart, playBingo, isMuted, toggleMute } from '@/lib/sound';
import { cn } from '@/lib/utils';
import { placeLabel } from '@/lib/game/place-label';
import type { Room } from '@/types/game';
import type { PresencePlayer } from '@/hooks/useRealtimeRoom';

/** Fallback line names, for when the winner's marks have not reached us. */
const PATTERN_NAMES: Record<string, string> = {
  row: 'Row',
  column: 'Column',
  diagonal: 'Diagonal',
  four_corners: 'Four Corners',
  blackout: 'Blackout',
  custom: 'Custom Pattern',
};

interface GameViewProps {
  room: Room;
  currentPlayerId: string;
  presentPlayers: PresencePlayer[];
  connection: 'connecting' | 'live' | 'reconnecting';
  /** Who runs the room now: the original host, or a friend standing in. */
  hostId: string;
  hostOffer: HostOffer | null;
  confirmHost: () => Promise<boolean>;
  onMarkSquare: (marks: number[]) => void;
  onBingoClaim: () => Promise<void>;
  onNewRound: () => Promise<void>;
  onEndGame: () => Promise<void>;
  /** Host: New Round or End Night in flight, shown on whichever pair is on screen. */
  hostAction?: HostAction | null;
  /** Set only after the rejoin restore gave up: the skeleton's Try Again. */
  onRetryRestore?: () => Promise<void>;
  onSwapGames: (dropGameTagId: string, targetGameTagId: string, replacements: SwapReplacements) => Promise<void>;
  /** Host only: what the swap picker lists for one direction. */
  onLoadSwapPlan: (dropGameTagId: string, targetGameTagId: string) => Promise<SwapPlan>;
  /** Host only: redraw every board in another card style for the rest of the night. */
  onSetStyle: (stylePreset: string) => Promise<void>;
  onCallNext: (callsMade: number) => Promise<void>;
}

export function GameView({
  room,
  currentPlayerId,
  presentPlayers,
  connection,
  hostId,
  hostOffer,
  confirmHost,
  onMarkSquare,
  onBingoClaim,
  onNewRound,
  onEndGame,
  hostAction = null,
  onRetryRestore,
  onSwapGames,
  onLoadSwapPlan,
  onSetStyle,
  onCallNext,
}: GameViewProps) {
  const { player } = usePlayer();
  const {
    gameId, myCard, myMarks, boardSize, freeSpace,
    winners: storeWinners, hasClaimed, roundNumber, cardStyles, gameMode, others,
  } = useGameStore();

  const { canMark, currentWin, calledGridIndices } = useGameState();
  const dev = useDevState();

  const isHost = currentPlayerId === hostId;
  const isTraditional = gameMode === 'traditional';
  const winners = dev?.winners ?? storeWinners;
  const iAmWinner = winners.some((w) => w.playerId === currentPlayerId);

  // Dev overrides stand in for the store so the states that are hard to stage
  // live (dropped connection, unsynced board, a full 6x6 room) can be captured.
  const size = dev?.boardSize ?? boardSize;
  const free = dev?.freeSpace ?? freeSpace;
  const card = dev?.card ?? myCard;
  const marks = dev?.marks ?? myMarks;
  const styles = dev?.styles ?? cardStyles;
  const totalSquares = size * size;
  const isReconnecting = dev?.forceReconnecting || connection !== 'live';

  // Track mute state so the toggle button re-renders
  const [muted, setMuted] = useState(() => isMuted());

  // Play the "game on" sound whenever a new round starts (gameId changes)
  const prevGameIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (gameId && gameId !== prevGameIdRef.current) {
      playRoundStart();
      prevGameIdRef.current = gameId;
    }
  }, [gameId]);

  // ── The win sequence ────────────────────────────────────────────────────
  // Driven by `winners.length` rather than by the claim, so it runs identically
  // on every client — the winner's own tab included — and exactly once per
  // winner. The claimant adds itself at claim time, everyone else hears
  // `bingo_confirmed` or replays it from the DB; addWinner is idempotent, so
  // however many of those reach a tab, the length grows once per winner.
  const announcedRef = useRef(0);
  useEffect(() => {
    if (winners.length <= announcedRef.current) {
      // A new round empties the list, and a retracted win shrinks it: neither
      // announces anything, and the count drops with it so the next real win
      // (a re-win after backing off included) announces again.
      announcedRef.current = winners.length;
      return;
    }
    announcedRef.current = winners.length;
    // The confetti is the banner's own (WinConfetti), keyed on the same count.
    playBingo();
  }, [winners.length]);

  // Auto-claim the moment a winning pattern is detected — no button needed
  useEffect(() => {
    if (currentWin && !hasClaimed && !iAmWinner && gameId) {
      useGameStore.getState().setHasClaimed(true);
      onBingoClaim().catch(() => {
        useGameStore.getState().setHasClaimed(false);
      });
    }
    // Only `currentWin` may trigger this. Adding onBingoClaim (a new identity
    // each parent render) plus hasClaimed would let a failed claim — which
    // resets hasClaimed to false — immediately re-fire in a retry loop.
  }, [currentWin]); // eslint-disable-line react-hooks/exhaustive-deps

  // The marks the board draws. Honor play also feeds these in as "called", so
  // they must be the displayed marks — under a dev override the store's own
  // marks would paint the called wash on squares the board shows unmarked.
  const markedSet = useMemo(() => new Set(marks), [marks]);

  const myLine = useMemo(
    // FREE's index is read off my card, not assumed central — small boards roam it.
    () => bestLine(new Set(marks), size, free ? freeIndexOf(card) : null),
    [marks, size, free, card],
  );
  const myOneAway = myLine?.remaining === 1;

  /**
   * Everyone else, most marks first, with anyone we have not read yet at the
   * bottom — an unknown board should never outrank a known one.
   */
  const livePlayers: OtherPlayer[] = useMemo(() => {
    const byId = new Map<string, OtherPlayer>();
    for (const other of Object.values(others)) {
      if (other.playerId !== currentPlayerId) byId.set(other.playerId, other);
    }
    // Someone in presence with no row yet still belongs in the rail, as syncing.
    for (const p of presentPlayers) {
      if (p.playerId === currentPlayerId || byId.has(p.playerId)) continue;
      byId.set(p.playerId, {
        playerId: p.playerId,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl ?? null,
        card: [],
        marks: [],
        won: false,
        finishPosition: null,
        synced: false,
      });
    }

    return [...byId.values()].sort((a, b) => {
      if (a.synced !== b.synced) return a.synced ? -1 : 1;
      return b.marks.length - a.marks.length;
    });
  }, [others, presentPlayers, currentPlayerId]);

  const rail = dev?.others ?? livePlayers;

  // Winners keyed by id so the rail can hand each card its own placing.
  const winnerById = useMemo(
    () => new Map(winners.map((w, i) => [w.playerId, { winner: w, position: i + 1 }])),
    [winners],
  );
  const myPlacing = winnerById.get(currentPlayerId)?.position ?? null;

  /**
   * The banner says which line the first winner completed, not merely which
   * pattern they claimed: `Column 2` beats `Column`. That needs their marks,
   * which we have for anyone in the rail (and for ourselves). When the marks
   * have not landed yet, the claimed pattern is the honest fallback.
   */
  const patternLabel = useMemo(() => {
    const first = winners[0];
    if (!first) return '';
    const isMe = first.playerId === currentPlayerId;
    const winnerEntry = isMe ? undefined : rail.find((o) => o.playerId === first.playerId);
    const winnerMarks = isMe ? marks : winnerEntry?.marks;
    // Each player's FREE can sit somewhere different, so read the winner's card.
    const winnerCard = isMe ? card : winnerEntry?.card;
    if (winnerMarks && winnerMarks.length > 0) {
      const line = bestLine(new Set(winnerMarks), size, free ? freeIndexOf(winnerCard) : null);
      if (line && line.remaining === 0) {
        return line.kind === 'diagonal' ? 'Diagonal'
          : `${line.kind === 'row' ? 'Row' : 'Column'} ${line.index + 1}`;
      }
    }
    return PATTERN_NAMES[first.pattern] ?? 'Bingo';
  }, [winners, currentPlayerId, marks, card, rail, size, free]);

  // The legend names only the games on my board. A legacy card has no legend,
  // so this is empty.
  const legendGames = useMemo(() => cardLegend(styles.legend, card), [styles.legend, card]);

  // Games across EVERY card in the round, not just mine: the host's own board
  // may already be free of Rocket League while a friend's still has some.
  // Named from the legend; a game the legend cannot name is left out so the
  // button never reads "Swap undefined".
  const swapGames = useMemo(() => {
    const ids = gamesOnCards([card, ...Object.values(others).map((o) => o.card)]);
    return ids.flatMap((gameTagId) => {
      const game = squareGame(styles.legend, gameTagId);
      return game ? [{ gameTagId, name: game.name, game }] : [];
    });
  }, [card, others, styles.legend]);
  function handleMark(gridIndex: number) {
    if (!canMark(gridIndex)) return; // blocks free space; in traditional mode, uncalled squares too
    useGameStore.getState().toggleMark(gridIndex);
    playMark();
    // Broadcast updated marks so everyone else's rail stays live
    const newMarks = useGameStore.getState().myMarks;
    onMarkSquare(newMarks);
  }

  // The card is still being restored or generated. The skeleton shares this
  // screen's geometry, so the real board appears exactly where its outline was.
  if (!dev?.card && (!gameId || myCard.length === 0)) {
    return <GameSkeleton joinCode={room.join_code} boardSize={size} onRetry={onRetryRestore} />;
  }

  const displayName = player?.display_name ?? 'You';
  const freeIndexIn = (squares: typeof card) => (free ? freeIndexOf(squares) : null);

  // Three layouts, one tree: my board stays the same element throughout, so a
  // win resizes it instead of dealing it again.
  const first = winners[0];
  const friendWon = first !== undefined && first.playerId !== currentPlayerId;
  const layout = !first ? 'live' : friendWon ? 'friendWon' : 'iWon';
  // The winner's card goes beside mine once it is here to draw; until then
  // they stay in the list with everyone else.
  const winnerSeat = friendWon ? rail.find((o) => o.playerId === first.playerId && o.synced && o.card.length > 0) : undefined;
  const seats = rail.filter((o) => o !== winnerSeat);
  const myWin = winnerById.get(currentPlayerId)?.winner;

  const friends = seats.length === 0 ? (
    // The winner's card already says someone is here.
    winnerSeat ? null : <p>Nobody else is here yet. Share the link.</p>
  ) : (
    // --seat is the widest board at which every friend still fits the column.
    <div className="h-full min-h-0 [container-type:size]">
      <ul
        aria-label="Everyone Else"
        className={cn('flex h-full flex-col overflow-y-auto', friendWon ? 'gap-4' : 'justify-evenly gap-3')}
        style={{
          '--seat': friendWon
            ? `clamp(3.5rem, calc((100cqh - ${seats.length * 5}rem) / ${seats.length}), 8.5rem)`
            : `clamp(3.5rem, calc((100cqh - ${(seats.length - 1) * 0.75}rem) / ${seats.length}), 9.25rem)`,
        } as CSSProperties}
      >
        {seats.map((other) => (
          <RailCard
            key={other.playerId}
            other={other}
            boardSize={size}
            freeSpace={free}
            isHost={other.playerId === hostId}
            place={winnerById.get(other.playerId)?.position ?? null}
            winPattern={winnerById.get(other.playerId)?.winner.pattern}
            stacked={friendWon}
          />
        ))}
      </ul>
    </div>
  );

  const calling = isTraditional && (
    <>
      {isHost && gameId && <CallerPanel gameId={gameId} confirmHost={confirmHost} onCallNext={onCallNext} />}
      <section className="grid gap-2">
        <h2 className="font-semibold text-foreground">Called Items</h2>
        <CalledItems />
      </section>
    </>
  );

  const roundStatus = (
    <span role="status" className={cn('whitespace-nowrap', isReconnecting && 'font-semibold text-primary')}>
      Round {roundNumber}, {isReconnecting ? 'Reconnecting' : 'Live'}
    </span>
  );

  const myStatus = (
    <div className="flex h-9 min-w-0 items-center gap-4">
      <span className="flex min-w-0 items-center gap-2.5">
        <PlayerAvatar
          playerId={currentPlayerId}
          displayName={displayName}
          avatarUrl={player?.avatar_url}
          size="sm"
        />
        <b data-hero-name className="truncate text-[1.75rem] leading-tight font-semibold text-foreground">{displayName}</b>
      </span>
      <span className="shrink-0 tabular-nums">{marks.length}/{totalSquares}</span>
      <span className={cn('truncate', (myOneAway || myPlacing) && 'font-semibold text-primary')}>
        {bestLineLabel(myLine)}{myPlacing ? `, ${placeLabel(myPlacing)} Place` : ''}
      </span>
    </div>
  );

  return (
    <main className={cn('fit-screen', first ? GAME_FRAME.won : GAME_FRAME.live)}>
      <TopBar
        left={
          <>
            <BrandLink />
            <b className="text-[1.75rem] font-semibold text-foreground select-all">{room.join_code}</b>
          </>
        }
        right={
          <>
            <IconButton icon={LinkIcon} label="Copy Invite Link" onClick={() => void copyLink()} />
            <IconButton
              icon={muted ? VolumeX : Volume2}
              label={muted ? 'Sound Off' : 'Sound On'}
              on={!muted}
              onClick={() => setMuted(toggleMute())}
            />
          </>
        }
      >
        {/* Beside two full cards there is no column left for the games list. */}
        {friendWon ? <BoardLegend games={legendGames} className="flex-nowrap max-[1100px]:hidden" /> : roundStatus}
      </TopBar>

      {first && (
        <WinBanner
          winners={winners}
          patternLabel={patternLabel}
          currentPlayerId={currentPlayerId}
          avatarUrl={(friendWon ? rail.find((o) => o.playerId === first.playerId)?.avatarUrl : player?.avatar_url) ?? null}
        />
      )}

      <div className={GAME_COLUMNS[layout]}>
        {winnerSeat && first ? (
          <section aria-label={`${winnerSeat.displayName}'s card`} className="is-theirs grid min-h-0 grid-rows-[2.25rem_minmax(0,1fr)] gap-3">
            <div className="flex min-w-0 items-center gap-4">
              <span className="flex min-w-0 items-center gap-2.5">
                <PlayerAvatar playerId={winnerSeat.playerId} displayName={winnerSeat.displayName} avatarUrl={winnerSeat.avatarUrl} size="sm" />
                <b className="truncate text-[1.75rem] leading-tight font-semibold text-foreground">{winnerSeat.displayName}</b>
              </span>
              <span className="shrink-0 tabular-nums">{winnerSeat.marks.length}/{totalSquares}</span>
              <span className="truncate font-semibold text-theirs">{patternLabel}, 1st Place</span>
            </div>
            <div className="board-space items-start justify-items-start">
              <div className="board-fit">
                <BingoBoard
                  items={winnerSeat.card}
                  boardSize={size}
                  styles={styles}
                  markedIndices={new Set(winnerSeat.marks)}
                  winLine={winCells(new Set(winnerSeat.marks), size, freeIndexIn(winnerSeat.card), first.pattern)}
                  theirs
                />
              </div>
            </div>
          </section>
        ) : (
          <div className="min-h-0">{!friendWon && friends}</div>
        )}

        <section aria-label="Your card" className={cn('grid min-h-0 gap-3', friendWon ? 'grid-rows-[2.25rem_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1fr)]')}>
          {friendWon && myStatus}
          <div key="board" className={cn('board-space', friendWon && 'items-start justify-items-start')}>
            <div
              // Keyed on gameId so a new round remounts the board and the flip plays.
              key={gameId ?? 'no-game'}
              className="call-flip board-fit"
            >
              <BingoBoard
                items={card}
                boardSize={size}
                styles={styles}
                markedIndices={markedSet}
                // Traditional: squares that were called but not marked yet are
                // ringed. Honor play has no caller, so nothing is.
                calledIndices={dev?.called ? new Set(dev.called) : isTraditional ? calledGridIndices : undefined}
                winLine={myWin ? winCells(markedSet, size, freeIndexIn(card), myWin.pattern) : undefined}
                onMarkSquare={handleMark}
              />
            </div>
          </div>
        </section>

        <div className={cn('@container flex min-h-0 flex-col gap-6', !friendWon && !isTraditional && 'justify-center', isTraditional && 'overflow-y-auto')}>
          {friendWon ? (
            <div className="min-h-0 flex-1">{friends}</div>
          ) : (
            <BoardLegend games={legendGames} layout="column" className={cn(!isTraditional && 'justify-self-end self-end')} />
          )}
          {calling}
        </div>
      </div>

      <footer className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-6">
        <span>{friendWon && roundStatus}</span>
        {layout === 'iWon' && isHost ? (
          <button
            type="button"
            className={BTN_MAIN}
            onClick={() => void onNewRound()}
            disabled={hostAction !== null}
            aria-busy={hostAction === 'new-round' || undefined}
          >
            {hostAction === 'new-round' && <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" />}
            {hostAction === 'new-round' ? 'Starting…' : 'New Round'}
          </button>
        ) : friendWon ? <span /> : myStatus}
        <div className="flex min-w-0 justify-end">
          {/* Here for the whole round: one that just ended is exactly when a
              missing host leaves everyone stuck. */}
          {hostOffer ? (
            <TakeHost offer={hostOffer} compact />
          ) : isHost && (
            <HostControls
              onNewRound={() => void onNewRound()}
              onEndGame={() => void onEndGame()}
              hostAction={hostAction}
              hideNewRound={layout === 'iWon'}
              swapGames={swapGames}
              onSwapGames={onSwapGames}
              onLoadSwapPlan={onLoadSwapPlan}
              stylePreset={styles.preset ?? 'default'}
              onSetStyle={onSetStyle}
            />
          )}
        </div>
      </footer>
    </main>
  );
}
