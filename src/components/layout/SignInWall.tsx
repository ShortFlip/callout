'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BingoBoard } from '@/components/board/BingoBoard';
import { CalloutMark } from '@/components/layout/CalloutMark';
import { signInWithDiscord } from '@/lib/auth/sign-in';
import { BTN_MAIN } from '@/lib/main-button';
import type { SquareItem } from '@/types/card';
import type { LegendEntry } from '@/types/library';

/**
 * The whole app until you sign in with Discord.
 *
 * Why it replaces the page instead of offering anonymous play: every anonymous
 * visit used to mint a players row, and a new PC or cleared cache split
 * someone's stats across rows (five for Ryann by the rename). With the login
 * as the only way in, a player exists only once (decision 0007).
 */
export function SignInWall() {
  const [isSigningIn, setIsSigningIn] = useState(false);

  async function handleSignIn() {
    setIsSigningIn(true);
    await signInWithDiscord();
    // Only a failure gets here; success has already left for Discord.
    setIsSigningIn(false);
  }

  return (
    <main className="fit-screen grid h-screen grid-cols-[auto_minmax(0,1fr)] items-center gap-10 px-10 py-6">
      <div className="grid justify-items-start gap-8">
        <CalloutMark className="size-36" />
        <h1 className="text-[6.5rem] leading-none font-semibold">Callout</h1>
        <p className="text-[1.75rem] leading-tight text-muted-foreground">Bingo For Game Night</p>
        <button type="button" className={BTN_MAIN} onClick={handleSignIn} disabled={isSigningIn} aria-busy={isSigningIn || undefined}>
          {isSigningIn && <Loader2 className="size-5 animate-spin motion-reduce:animate-none" />}
          Sign In With Discord
        </button>
      </div>
      {/* A won card says what the app is faster than a sentence would. */}
      <div className="board-space h-full justify-items-end" aria-hidden>
        <div className="board-fit max-w-[38rem]">
          <BingoBoard items={SAMPLE} boardSize={5} styles={{ legend: LEGEND }} markedIndices={MARKS} winLine={WIN} />
        </div>
      </div>
    </main>
  );
}

const LEGEND: LegendEntry[] = [
  { gameTagId: 'rl', name: 'Rocket League', color: 'sky', icon: 'car' },
  { gameTagId: 'cod', name: 'Call of Duty', color: 'orange', icon: 'crosshair' },
];
const RL = new Set([
  'Flip reset attempt', 'Demo on kickoff', 'Double touch goal', 'Reverse boost fail', 'Own goal', 'Calls a bad play',
  'Ceiling shot', 'Overtime win', 'Controller disconnects', 'Whiffed open net', 'Someone rage quits', 'Forfeit vote',
]);
const SAMPLE: SquareItem[] = [
  'Wrong loadout', 'Flip reset attempt', 'Demo on kickoff', 'Double touch goal', 'UAV goes up',
  'Reverse boost fail', 'Last one alive', 'Clutch revive', 'Knife kill', 'Own goal',
  'Calls a bad play', 'Ceiling shot', '', 'Overtime win', 'Team wipe',
  'Controller disconnects', 'Whiffed open net', 'Spawn trapped', 'Someone rage quits', 'Lag excuse',
  'Headshot streak', 'Grenade suicide', 'Killed by a dog', 'Camping accusation', 'Forfeit vote',
].map((text) => (text ? { text, gameTagId: RL.has(text) ? 'rl' : 'cod' } : { text: 'Free', isFreeSpace: true }));
const WIN = new Set([10, 11, 12, 13, 14]);
const MARKS = new Set([1, 8, 9, ...WIN, 17, 21]);
