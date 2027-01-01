# 0014: A send ends when its channel does

**Date:** 2027-01-01

**Symptom:** In a Traditional game, Call Next stayed gray if the host's connection
dropped right after a call. Only a refresh brought it back.

**Measurement:** `node scripts/gates/boards-and-rounds.mjs 'drop right after a call'`
holds back the server's answer, then cuts the socket. Before the fix the button was
still gray after 5 seconds, and no second call could be made.

**Rule:** Every `channel.send` goes through the channel's `DropSignal`
(`orDropped`). Nothing awaits a bare `channel.send`.

**Code site:** `src/lib/realtime/drop-channel.ts` (`createDropSignal`),
`src/hooks/useRealtimeRoom.ts` (`broadcast`, `flushPending`),
`src/components/game/CallerPanel.tsx`.

## Why

With `ack: true`, `send()` waits for the server's answer or a 10 second timeout.
realtime-js 2.121.0 delivers both through the channel's own listeners, and
`removeChannel` clears those. We remove a dropped channel at once (decision 0006), so
a send caught in between never settles: not "ok", not "timed out", nothing.

Two things went wrong from that. Whoever awaited the send hung, which is the gray
button. And `broadcast` only queues a message for the next connection when its send
comes back as failed, so the message was lost. The database catch-up hid most of that.

A drop now answers every waiting send with `dropped`, which queues it like any other
failure. The server may have received it already; that is fine, because every receiver
ignores a repeat.

The host's own screen also moved only when its announcement echoed back. The call is
saved by then, so the panel now moves as soon as the save lands.

Giving Call Next its own timeout was rejected: the button would return, but the
message would still be lost, and so would every other kind of message.
