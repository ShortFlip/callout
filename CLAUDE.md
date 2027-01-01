# CLAUDE.md — Callout

> A real-time multiplayer bingo platform for small friend groups.

**Callout** is a web-hosted, real-time multiplayer bingo app. A host creates a custom bingo card template, starts a game room, and friends join via a short room code. The host calls items from a caller panel, players mark squares on their synced boards, and the system detects/verifies wins. Game history, leaderboards, and stats persist across sessions. You sign in with Discord: the login is the identity, so you are one player on every PC. No email or passwords.

**Target audience:** 3-5 friends playing recurring bingo nights.

---

## Tech Stack

- **App:** Next.js (App Router; read `AGENTS.md` first), TypeScript, Tailwind CSS v4, shadcn/ui, Zustand
- **Backend:** Supabase (PostgreSQL, Realtime over WebSocket channels, Storage for images, Auth)
- **Sign-in:** Discord login, required; anonymous only on the mock; no email
- **Tests:** Vitest
- **Hosting:** Cloudflare Workers (OpenNext), deployed by GitHub Actions on push to `master`

Versions live only in `package.json` (decision 0001). TypeScript is there twice on purpose: `@typescript/native` is the compiler behind `tsc`, and `typescript` is the older API that typescript-eslint and Next still need.

---

**Before writing or changing any interface code — read `DESIGN.md`.**
If a request conflicts with DESIGN.md, say so before building.
Where it is silent, do not fill the gap with framework defaults; ask.

## Design Direction

The bingo card is the picture: solid squares, two people colors (mine and theirs), icons instead of words. `DESIGN.md` is the binding design system. Colors live at the top of `src/app/globals.css` (four themes of seven values each, listed in `src/lib/theme.ts`); do not copy hex values here.

- **Type:** Jost for everything (numbers use `tabular-nums`), JetBrains Mono only for claim codes (O/0, I/1).
- **Components:** shadcn/ui as the base; cards 10px corners, buttons 8; 4px spacing scale; every interactive element has hover, active, focus and disabled states.
- **Motion:** 150ms micro-interactions, 300ms panels and modals. The bingo banner is the one loud moment. Confetti and sound are non-negotiable.
- **Mode:** Slate (dark) is the default; two of the four themes are light and must look right.

---

## Architecture

Full detail (broadcast list, identity, seeded cards, win detection): `docs/architecture.md`. Where things live: `docs/project-structure.md`.

- No server code runs in the game loop. A win is whatever the claimant's tab detects (decision 0002); the database only gives out the places (0012).
- The host is the source of truth for game progression: only the host calls items and resets rounds.
- Realtime lives on `room:{roomCode}`; only `useRealtimeRoom` owns the channel, and broadcast payload types live there.
- The schema is `supabase/migrations/` plus the generated `src/lib/supabase/types.ts`; a **night is a room** (`game_nights` is unused).
- Styling is Tailwind v4 with the theme in `globals.css` (`@theme inline`); there is no `tailwind.config.ts`.

---

## Code Conventions

### General
- **TypeScript strict mode** — no `any` unless absolutely unavoidable (and comment why)
- **Functional components only** — no class components
- **Named exports** — no default exports except for Next.js pages/layouts
- **No barrel files** — import each component from its own file (`@/components/game/GameView`); no `index.ts` exists under `src/`
- **Comments** — explain the "why", not the "what". Add comments for non-obvious logic, game rules, and algorithm choices

### File Naming
- Components: `PascalCase.tsx`
- Utilities/hooks/stores: `camelCase.ts`
- Types: `camelCase.ts` (colocated with feature or in `types/`)

### Component Pattern
`'use client'` when interactive, a named export with a typed `Props` interface, classes merged with `cn()` from `@/lib/utils` (worked example in `docs/spec/component-pattern-example.md`).

### State Management
- **Zustand stores** for game state, editor state, player identity
- **React state** for component-local UI state (modals, inputs, hover)
- **Supabase Realtime** for cross-client sync — events update Zustand stores
- Never put Supabase Realtime subscriptions in components directly — always go through `useRealtimeRoom` hook

### Supabase Patterns
- Use `@supabase/ssr` for server-side operations
- Browser client: `createClient()` in `lib/supabase/client.ts`
- Server client: `createClient()` (async) in `lib/supabase/server.ts`
- Always handle Supabase errors explicitly — never swallow them
- Use generated types from `supabase gen types typescript`

### Error Handling
- Wrap all Supabase calls in try/catch
- Show user-facing errors via toast (shadcn/ui toast or sonner)
- Log errors to console in development
- Never expose raw database errors to users

---

## Environment Variables

```env
# .env.local
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Running locally, type check, lint and migrations: `README.md`.

---

## Deployment

A push to `master` deploys to Cloudflare Workers through `.github/workflows/deploy.yml`; PRs run the same gates plus a dry run and the game gate. After every deploy a browser opens the live site; if it is broken, the previous version goes back up and a `deploy-failed` issue opens. Never Cloudflare Pages, and never a local `cf:deploy` without `keep_vars` in `wrangler.toml`. Details: README "Deployment".

Dependabot's minor and patch PRs merge and deploy themselves once CI passes and every npm package in them is 7 days old (`.github/workflows/dependabot-automerge.yml`), never from 5 PM to 2 AM Pacific and never while a `deploy-failed` issue is open; majors stay open for a person.

---

## Testing

- `npm test` (Vitest) gates every PR; pages and components have no tests. Coverage list: README "Tests".
- Every visual check runs on `npm run dev:mock` (:3123, fake Supabase, anonymous play on); plain `npm run dev` hits the LIVE project behind the Discord wall.
- Any change to saving, rejoining, rounds or the live connection must pass `scripts/gates/boards-and-rounds.mjs` before it ships: real browser windows against `dev:mock` started with `MOCK_FRIENDS_ONLINE=0`, printing `GATE <name>: PASS/FAIL`. New gates use the global Playwright CLI and live in that tracked folder.
- Before playing test games, check that `node_modules` matches the lockfile (`npm ls next @supabase/supabase-js`); if not, run `npm ci`. Dependabot merges on GitHub, so this PC falls behind what is live.

---

## Notes

- The name is **Callout** (renamed from Squares, along with the Worker URL, repo and `callout:*` storage keys).
- This is a personal project for 3-5 friends. No need for rate limiting, abuse prevention, or enterprise features in MVP.
- Sound effects and confetti are non-negotiable. They make the game.
- **Desktop only.** Callout lives on a second monitor beside Discord while the
  main monitor is playing something else. Assume ~1280×800 minimum. No mobile work.

---

## Decisions

Read the file before changing the code it names. Each keeps the original text verbatim.

- Stay on Next.js + Supabase Realtime + Zustand + shadcn/ui — no custom socket server, no Redux; versions come from `package.json` — docs/decisions/0001-stack-choices.md
- A win is whatever the claimant's tab detects; no Edge Function (its "RLS open" half is replaced by 0009) — docs/decisions/0002-client-side-win-verification.md
- Every room keeps a `template_id` (unsaved cards are `saved = false` rows; Remove unsaves, never deletes); owner-only writes check the returned row count; after regenerating types, re-mark `players.Insert.claim_code` optional — docs/decisions/0003-item-library.md
- The card is a list he fills: new cards start empty, Add never evicts, Randomize is the only random step and a game's number covers the whole card, and nothing else moves a square; replacing a card with unsaved squares offers Undo — docs/decisions/0004-card-is-a-list-he-fills.md
- Design audit rulings: captions are Title Case via SECTION_LABEL, radius caps at 10 (panels 10, cards 8, controls 6), loading lists use SkeletonRows and spinners live only in their button — docs/decisions/0005-design-audit-2026-10-04.md
- Discord sign-in is required (anonymous only on the mock); a session finds its player by `auth_id`, never `browser_id`; one row per login; linked players wear their Discord avatar; Sign Out is this browser only, and nothing from the URL reaches a toast — docs/decisions/0007-discord-login-is-the-identity.md
- Never call `removeChannel` inside that channel's own status callback; a dropped channel goes through `createChannelDropper` (once, on a microtask) and only its first report moves the backoff — docs/decisions/0006-dropped-channel-removed-once.md
- Every PR plays the game gate, every deploy is checked live and rolled back if broken, quiet hours hold the merge (not the deploy), and only minor and patch whose npm packages are all a week old are safe; the Cloudflare token stays in jobs that run only wrangler; a migration must still work with the version before it — docs/decisions/0008-safe-updates.md
- Only logins ticked in `public.friends` can read or write anything; every new table needs the restrictive `friends only` policy; room channels are `private: true` and "Allow public access" stays off; the server never refreshes a login — docs/decisions/0009-friends-only.md
- Card JSON (`items`, `styles`, `card_data`, `marks`, a round's `call_list`, a room's `winPatterns`, and live messages carrying them) is read only through `src/lib/card-data.ts`, never cast; a bad square is blanked in place, never removed; card colors are hex — docs/decisions/0010-card-json-has-one-reader.md
- Who is hosting is `acting_host_id ?? host_id` through `useRoomHost`, never `room.host_id` alone; every host action awaits `confirmHost()`; a late round start or call count never moves the room backwards — docs/decisions/0011-host-takeover.md
- Wins are saved only through `claim_win()` and taken back only through `retract_win()`; a tab never works out its own place, and nothing else writes `won`, `finish_position` or `win_pattern` — docs/decisions/0012-database-gives-win-places.md
- Color means whose it is (`--primary` mine, `--theirs` everyone else), no third accent; boards are drawn only by `.board`/`.square`; my board stays one element through a win; hosting asks for no room name — docs/decisions/0013-two-colors-solid-squares.md
- Every channel send goes through its channel's `DropSignal` (`orDropped`): a send caught by a drop never settles by itself, so it would hang its caller and lose the message — docs/decisions/0014-a-send-ends-when-its-channel-does.md

### Plans

- Item Library: built in PRs #25–#29 (tagged items, saved cards, one shared set per night, game icon markers); the build plan's decision log wins over the spec — docs/plans/item-library.md, docs/plans/item-library-build.md

### Original spec

The first-written plan, kept verbatim in `docs/spec/`. Where it disagrees with the code, the code wins.

- Replaced by decision 0007: the plan had no login, only a `browserId` and a claim code. Kept as history — docs/spec/identity-without-login.md
- Cards stay seed-reproducible but `card_data` is what the app reads; `custom` win patterns are unimplemented — docs/spec/seeded-cards-and-win-patterns.md
- The migrations and `types.ts` are the schema, not the planned table list; RLS is friends-only (0009), `game_nights` unused — docs/spec/database-schema-as-planned.md
- The Phase 1–5 plan is history: where it disagrees with the code, the code wins; ask before building a plan item — docs/spec/original-phase-plan.md
- Import `cn` from `@/lib/utils`, never `@/lib/utils/cn` (the old example's path does not exist) — docs/spec/component-pattern-example.md

---

## Known gaps

Tracked as GitHub Issues (`gh issue list`); none block a game night. Client-side wins are decision 0002.
