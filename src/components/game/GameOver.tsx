'use client';

import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import { BingoBoard } from '@/components/board/BingoBoard';
import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { MiniBoard } from '@/components/board/MiniBoard';
import { BrandLink, MainNav, TopBar } from '@/components/layout/TopBar';
import { LoadError } from '@/components/layout/LoadError';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { useLastRound, type LastRound } from '@/hooks/useLastRound';
import { freeIndexOf, winCells, winLabel } from '@/lib/game/win-detection';
import { placeLabel } from '@/lib/game/place-label';
import { BTN_MAIN } from '@/lib/main-button';
import { cn } from '@/lib/utils';
import type { OtherPlayer } from '@/stores/gameStore';
import type { Room } from '@/types/game';
import { TakeHost, type HostOffer } from './TakeHost';
import { WinBanner } from './WinBanner';

interface GameOverProps {
  room: Room;
  currentPlayerId: string;
  /** Who runs the room now: the original host, or a friend standing in. */
  hostId: string;
  hostOffer: HostOffer | null;
  onNewRound: () => Promise<void>;
  /** Play Again's request is in flight: the button spins and says Starting…. */
  isStarting: boolean;
}

const WORD_LINK =
  'rounded-md outline-none transition-colors duration-150 hover:text-foreground active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring';

/** The night is over: how its last round ended, with everyone's card. */
export function GameOver({ room, currentPlayerId, hostId, hostOffer, onNewRound, isStarting }: GameOverProps) {
  const { round, isLoading, failed, retry } = useLastRound(room);
  const winner = round?.winners[0];
  const winnerCard = round?.players.find((p) => p.playerId === winner?.playerId);
  const isHost = currentPlayerId === hostId;

  return (
    <main className="fit-screen grid h-screen grid-rows-[3rem_8.5rem_minmax(0,1fr)_3.25rem] gap-4 overflow-hidden px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground">
      <TopBar left={<BrandLink />} right={<MainNav />} />

      {round && winner ? (
        <WinBanner
          winners={round.winners}
          patternLabel={winLabel(winnerCard?.marks ?? [], round.boardSize, freeIndexFor(round, winnerCard), winner.pattern)}
          currentPlayerId={currentPlayerId}
          avatarUrl={winnerCard?.avatarUrl ?? null}
          finishedRound={round.roundNumber}
        />
      ) : isLoading ? <span /> : (
        <div className="flex items-baseline gap-6 self-center">
          <h1 className="text-[4.75rem] leading-none font-semibold text-foreground">Game Over</h1>
          {round && <span className="text-[1.75rem]">Nobody Won Round {round.roundNumber}</span>}
        </div>
      )}

      {failed ? (
        <LoadError title="Couldn't Load The Last Round" onRetry={retry} className="w-96 place-self-center" />
      ) : isLoading ? (
        <div role="status" aria-label="Loading the last round" className="flex min-h-0 items-center">
          <div className="board-space h-full w-[25.5rem]"><BoardSkeleton className="board-fit" /></div>
        </div>
      ) : round && round.players.length > 0 ? (
        <FinalBoards round={round} currentPlayerId={currentPlayerId} />
      ) : <span />}

      <footer className="grid grid-cols-[1fr_auto_1fr] items-center gap-6">
        {/* Everyone gets this, not just the host. A night is a room, so the
            room id opens exactly this night. */}
        <Link href={`/history?night=${room.id}`} className={`${WORD_LINK} justify-self-start`}>Tonight&apos;s Results</Link>
        {isHost ? (
          <button type="button" className={BTN_MAIN} onClick={() => void onNewRound()} disabled={isStarting} aria-busy={isStarting || undefined}>
            {isStarting && <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" />}
            {isStarting ? 'Starting…' : 'Play Again'}
          </button>
        ) : hostOffer ? <TakeHost offer={hostOffer} /> : <span role="status">Waiting For The Host To Start</span>}
        <Link href="/" className={`${WORD_LINK} justify-self-end`}>Back To Home</Link>
      </footer>
    </main>
  );
}

function freeIndexFor(round: LastRound, player: OtherPlayer | undefined): number | null {
  return round.freeSpace && player ? freeIndexOf(player.card) : null;
}

/** The winner's card with its words, or mine when nobody won, then everyone else's marks. */
function FinalBoards({ round, currentPlayerId }: { round: LastRound; currentPlayerId: string }) {
  const placeOf = (player: OtherPlayer) => round.winners.findIndex((w) => w.playerId === player.playerId) + 1;
  const lineOf = (player: OtherPlayer) => {
    const win = round.winners.find((w) => w.playerId === player.playerId);
    return win && winCells(new Set(player.marks), round.boardSize, freeIndexFor(round, player), win.pattern);
  };
  const withCards = round.players.filter((p) => p.card.length > 0);
  const lead = withCards.find((p) => placeOf(p) === 1) ?? withCards.find((p) => p.playerId === currentPlayerId) ?? withCards[0];
  const rest = round.players
    .filter((p) => p !== lead)
    .sort((a, b) => (placeOf(a) || 99) - (placeOf(b) || 99) || b.marks.length - a.marks.length);

  return (
    <div className="flex min-h-0 items-center gap-10">
      {lead && (
        <section aria-label={`${lead.displayName}'s card`} className="board-space h-full w-[25.5rem] shrink-0">
          <div className="board-fit">
            <BingoBoard
              items={lead.card}
              boardSize={round.boardSize}
              styles={round.styles}
              markedIndices={new Set(lead.marks)}
              winLine={lineOf(lead)}
              theirs={lead.playerId !== currentPlayerId}
            />
          </div>
        </section>
      )}
      <ul aria-label="Everyone else" className={cn(
        'grid min-w-0 flex-1 justify-evenly gap-6',
        // Past four, one row leaves no room for the names.
        rest.length > 4 ? 'max-h-full grid-cols-[repeat(4,minmax(0,8.5rem))] overflow-y-auto' : 'auto-cols-[minmax(0,13.5rem)] grid-flow-col',
      )}>
        {rest.map((player) => {
          const place = placeOf(player);
          const line = lineOf(player);
          return (
            <li key={player.playerId} className="grid min-w-0 gap-4">
              <MiniBoard
                card={player.card}
                marks={player.marks}
                boardSize={round.boardSize}
                freeSpace={round.freeSpace}
                winLine={line && [...line]}
                mine={player.playerId === currentPlayerId}
              />
              <div className="flex min-w-0 items-center gap-2.5">
                <PlayerAvatar playerId={player.playerId} displayName={player.displayName} avatarUrl={player.avatarUrl} size="sm" />
                <b title={player.displayName} className={cn('min-w-0 truncate pb-0.5 font-semibold text-foreground', rest.length > 4 ? 'text-lg' : 'text-[1.5rem]')}>{player.displayName}</b>
                <span className="ml-auto shrink-0 tabular-nums">
                  {place ? `${placeLabel(place)} Place` : player.synced ? `${player.marks.length}/${round.boardSize ** 2}` : ''}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
