'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Link as LinkIcon } from 'lucide-react';
import { copyLink } from '@/lib/utils/copy-link';

/**
 * The lobby's invite: the room code, big enough to read aloud over a call, and
 * Copy Invite Link under it, because a pasted link is how friends really join.
 * No monospace needed here: room codes never contain 0, O, 1, I or L.
 */
export function RoomCodeDisplay({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A click just before leaving the lobby must not set state on an unmounted
  // component once the Copied tick expires.
  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  async function handleCopyLink() {
    // Guarded: clipboard access can be denied, and the fallback toast shows
    // the link itself so it can still be selected by hand.
    if (!(await copyLink())) return;
    setCopied(true);
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  const Icon = copied ? Check : LinkIcon;
  return (
    <div className="grid justify-items-start gap-6">
      <span className="text-[1.75rem] leading-none">Room Code</span>
      <b className="text-[6.5rem] leading-none font-semibold tracking-[0.02em] text-foreground select-all">{code}</b>
      <button
        type="button"
        onClick={handleCopyLink}
        className="flex h-10 cursor-pointer items-center gap-2.5 rounded-md text-xl text-foreground transition-colors duration-150 outline-none hover:text-primary active:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="size-6 text-primary" />
        {copied ? 'Link Copied' : 'Copy Invite Link'}
      </button>
    </div>
  );
}
