# 0009 — Only approved friends can read or write anything

- **Date:** 2026-12-31
- **Symptom:** The Discord wall was browser code. The tables and the room
  channels accepted anyone holding the public key, which every visitor gets.
- **Measurement:** After the migration, a signed-out caller on the live project
  read 0 rows from all nine tables, had every insert refused (42501), and was
  refused public and private channels. An approved login still joined a room.
- **Rule:**
  1. `public.friends` lists Discord logins, and `approved` is ticked by hand in
     the Supabase Table Editor. No API role can read or write that table.
  2. Every public table, and `storage.objects`, carries a RESTRICTIVE policy
     named `friends only`. **A migration that adds a table must add it too**;
     `friends-only.test.ts` fails otherwise. No views in `public`: a view skips
     the policies.
  3. You create and edit only your own `players` row. `auth_id` is never
     writable through the API. `link_player` and `claim_player` are gone; a
     friend with a new Discord account is moved over by hand in SQL.
  4. Room channels are `private: true`, and Supabase's Realtime setting "Allow
     public access" stays OFF.
  5. The server never refreshes a login (it cannot store the new cookie). It
     reads an expired one as signed out. `RoomShell` keeps a game already on
     screen and asks again once the browser has renewed it.
  6. In the browser, a database call without a login is an error, never an empty
     answer (`signed-in-fetch.ts`). RLS answers a lapsed login with "no rows"
     and 200, which the app would read as "everyone left" or "saved".
- **Code site:** `supabase/migrations/20261231000000_friends_only.sql`,
  `src/lib/supabase/__tests__/friends-only.test.ts`,
  `src/components/game/PlayerProvider.tsx` (`request_access`),
  `src/components/layout/WaitingForApproval.tsx`, `src/app/room/[code]/page.tsx`,
  `src/components/game/RoomShell.tsx`, `src/lib/supabase/server.ts`,
  `src/lib/supabase/signed-in-fetch.ts`

This replaces the "RLS open" half of decision 0002 and the `link_player` and
claim-code parts of 0007. Wins are still decided by the claimant's own tab.

## Approving a friend

They sign in with Discord and see Waiting For Approval. In Supabase, Table
Editor → `friends`, find their Discord username and tick `approved`. They press
Check Again. Unticking shuts them out; a live channel they already joined lasts
until their token renews, within the hour.

## What it costs

- Approval needs the Supabase dashboard. An in-app button would need an admin
  role, which is too much for something this rare.
- A signed-out visitor can test whether a room code exists (`room_exists`), so a
  shared link can show the sign-in screen instead of a 404. They learn nothing
  else about the room.
- Approved friends can still fake game events or edit each other's rounds. That
  is the trust decision in 0002, kept on purpose.
- Rolling the app back to a build before this one needs "Allow public access"
  switched back on, or its live messages are refused.
- The tests run the policies in PGlite, a real Postgres. Supabase's own Auth,
  Storage and Realtime servers are stand-ins there, so private channels are only
  proven on the live project.
