'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { KeyRound, LogIn } from 'lucide-react';
import { CreateRoomDialog } from '@/components/game/CreateRoomDialog';
import { CardShelf } from '@/components/home/CardShelf';
import { WinTally } from '@/components/home/WinTally';
import { BoardSkeleton } from '@/components/board/BoardSkeleton';
import { LoadError } from '@/components/layout/LoadError';
import { Brand, MainNav, TopBar } from '@/components/layout/TopBar';
import { IconButton } from '@/components/ui/icon-button';
import { useHostCards } from '@/hooks/useHostCards';
import { BTN_MAIN } from '@/lib/main-button';
import { cn } from '@/lib/utils';
import { normalizeRoomCode, isValidRoomCode } from '@/lib/game/room-code';
import { createClient } from '@/lib/supabase/client';
import { getLastRoom, clearLastRoom, type LastRoom } from '@/lib/utils/last-room';

// How long a remembered room stays offerable. A game night is one evening; a
// chip for yesterday's room is noise, not help.
const REJOIN_WINDOW_MS = 18 * 60 * 60 * 1000;

export default function HomePage() {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  // Null until we have confirmed with the database that the room is still live.
  const [rejoin, setRejoin] = useState<LastRoom | null>(null);
  const { cards, chosen, choose, remove, failed, retry } = useHostCards();

  // Offer a one-click way back into the room this browser was last in, but only
  // while that room is still going. Anything unexpected (no memory, stale
  // memory, room finished, query failed) leaves the button hidden.
  useEffect(() => {
    const last = getLastRoom();
    if (!last) return;
    if (Date.now() - new Date(last.savedAt).getTime() > REJOIN_WINDOW_MS) {
      clearLastRoom();
      return;
    }

    let cancelled = false;
    createClient()
      .from('rooms')
      .select('status')
      .eq('join_code', last.code)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          // Silent: the join box still works, so there is nothing to tell the player about.
          console.error('Failed to check the last room:', error);
          return;
        }
        if (!data || data.status === 'finished') {
          clearLastRoom();
          return;
        }
        setRejoin(last);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidRoomCode(joinCode)) {
      setJoinError('Enter All 6 Characters');
      return;
    }
    router.push(`/room/${joinCode}`);
  }

  return (
    <main className="fit-screen grid h-screen grid-rows-[auto_minmax(0,1fr)_3.5rem] gap-3 px-10 py-6 text-[1.0625rem] leading-tight text-muted-foreground">
      <TopBar left={<Brand large />} right={<MainNav />}>
        {/* The way back into a live room is the brightest thing up here. */}
        {rejoin && (
          <button
            type="button"
            onClick={() => router.push(`/room/${rejoin.code}`)}
            className="flex h-11 cursor-pointer items-center gap-2.5 rounded-lg bg-theirs px-5 font-semibold text-ink transition-opacity duration-150 outline-none hover:opacity-85 active:opacity-70 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogIn className="size-5" />
            Rejoin {rejoin.code}
          </button>
        )}
      </TopBar>

      {failed ? (
        <LoadError title="Couldn't Load Your Cards" onRetry={retry} className="w-96 place-self-center" />
      ) : cards === null ? (
        <div className="board-space" role="status" aria-label="Loading your cards">
          <BoardSkeleton className="max-w-[31rem] board-fit" />
        </div>
      ) : chosen ? (
        <CardShelf cards={cards} chosen={chosen} onChoose={choose} onRemove={(card) => void remove(card)} />
      ) : (
        <div className="grid min-h-0 grid-rows-[minmax(0,31rem)_auto] content-center gap-6">
          <div className="board-space"><EmptyBoard /></div>
          <p className="text-center">Build your first card in the Library, then host it here.</p>
        </div>
      )}

      <footer className="tip-up grid grid-cols-[1fr_auto_1fr] items-center gap-6">
        <WinTally />
        {cards?.length === 0 ? (
          <Link href="/library?new" className={BTN_MAIN}>Build A Card</Link>
        ) : (
          <button type="button" className={BTN_MAIN} disabled={!chosen} onClick={() => setCreateOpen(true)}>
            Host This Card
          </button>
        )}
        <form onSubmit={handleJoin} className="relative flex items-center gap-3 justify-self-end">
          <KeyRound className="size-[1.375rem]" aria-hidden />
          <input
            value={joinCode}
            onChange={(e) => {
              setJoinCode(normalizeRoomCode(e.target.value).slice(0, 6));
              setJoinError('');
            }}
            placeholder="Room Code"
            aria-label="Room Code"
            aria-invalid={joinError ? true : undefined}
            maxLength={6}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className={cn(
              'h-9 w-28 border-b-2 bg-transparent text-foreground uppercase outline-none transition-colors duration-150',
              'placeholder:text-muted-foreground placeholder:normal-case placeholder:opacity-100 hover:border-muted-foreground focus:border-foreground',
              joinError ? 'border-destructive' : 'border-input',
            )}
          />
          <IconButton type="submit" icon={LogIn} label="Join Room" className="tip-left" />
          {joinError && (
            <p role="alert" className="absolute right-0 bottom-full text-[max(13px,0.9375rem)] whitespace-nowrap text-destructive">
              {joinError}
            </p>
          )}
        </form>
      </footer>

      {chosen && (
        <CreateRoomDialog open={createOpen} onOpenChange={setCreateOpen} card={{ kind: 'saved', templateId: chosen.id }} />
      )}
    </main>
  );
}

/** A blank card, so a first visit shows what is being asked for. */
function EmptyBoard() {
  return (
    <div className="board board-fit grid-cols-5" aria-hidden>
      {Array.from({ length: 25 }, (_, i) => <div key={i} className="square" />)}
    </div>
  );
}
