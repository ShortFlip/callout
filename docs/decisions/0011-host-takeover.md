# 0011 — A friend can stand in for a host who drops out

- **Date:** 2027-01-01
- **Symptom:** Only the host could start a round or end the night, so a host who
  lost their PC or connection left everyone stuck (issue #98).
- **Measurement:** The gate's `host drops out`, `host drops out of the lobby` and
  `old host comes back` games play it in real windows. `take_host` runs on real
  Postgres in `host-takeover.test.ts`.
- **Rule:**
  1. `rooms.host_id` never changes: it says whose card, library and history the
     room uses. `rooms.acting_host_id` names the stand-in. "Who is hosting" is
     always `acting_host_id ?? host_id`, read through `useRoomHost`, and only
     `take_host()` changes it.
  2. Control never moves without a click. Take Over shows after the host has been
     missing for 60 seconds on a tab whose own connection is live. Take Back
     shows to the original host at any time.
  3. Every host action awaits `confirmHost()` first. That stops a tab that missed
     the handover, and the second half of a double-click: End Night and Start
     appear right where Take Over was.
  4. A message that changes who hosts is a hint to reread the room, never the
     answer itself.
  5. An old host's tab may come back with messages still queued. A round start
     older than the round on screen is ignored, and the call count never goes
     down within a round.
- **Code site:** `src/hooks/useRoomHost.ts`, `src/components/game/TakeHost.tsx`,
  `src/hooks/useRealtimeRoom.ts` (`host_changed`, `isReplaced`),
  `src/lib/game/enter-round.ts`,
  `supabase/migrations/20270101000000_host_takeover.sql`

## Note

The database does not check that the host is really gone. Friends trust each
other (decision 0009), and the cost of a wrong click is one Take Back.

If the read behind `confirmHost()` fails, the action goes ahead and its own write
reports the outage. Blocking instead would freeze the real host on a bad
connection. The price is small: a tab that missed the handover and also fails
that read can still act once.

A PC that slept can wake with the minute already over and a dead connection it
still believes in. When the timer is far overdue it waits 30 seconds more, longer
than the socket takes to notice.
