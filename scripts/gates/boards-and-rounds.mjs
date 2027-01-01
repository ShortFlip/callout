// Plays real multi-window games against `npm run dev:mock` and prints
// `GATE <name>: PASS/FAIL`. Exits 1 if any gate fails.
//
// Why: the unit tests never open a browser or a realtime channel. These are the
// games that lost a board, a bingo or a round in the 2026-12-24 audit, plus a
// whole ordinary night. Start the mock with MOCK_FRIENDS_ONLINE=0.
//
// Every address here is loopback, so this can only ever touch the mock.

import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BROWSER_IDS, IDS } from '../mock-supabase/fixtures.mjs';

const APP = `http://localhost:${process.env.MOCK_NEXT_PORT ?? '3123'}`;
const DB = 'http://127.0.0.1:54399';

// Playwright comes from the global @playwright/cli, so the app gains no dependency.
const globalModules = execSync('npm root -g', { encoding: 'utf8' }).trim();
const { chromium } = createRequire(path.join(globalModules, '@playwright', 'cli', 'package.json'))('playwright');

const SEATS = Object.entries(BROWSER_IDS).map(([key, browserId]) => ({ browserId, playerId: IDS[key] }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(200);
  }
  return false;
}

let failed = false;
function gate(name, ok, detail) {
  if (!ok) failed = true;
  console.log(`GATE ${name}: ${ok ? 'PASS' : 'FAIL'}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}

async function rest(query, init = {}) {
  const res = await fetch(`${DB}/rest/v1/${query}`, {
    ...init,
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
  });
  return res.json();
}

/** A new lobby hosted by seat 0, on the fixture game's card and settings unless others are given. */
async function makeRoom(templateId, oddSettings) {
  const [fixture] = await rest('rooms?select=*&join_code=eq.GAME22');
  const code = Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join('');
  const { template_id, settings, host_id } = fixture;
  const [room] = await rest('rooms', {
    method: 'POST',
    body: JSON.stringify({ template_id: templateId ?? template_id, settings: { ...settings, ...oddSettings }, host_id, join_code: code, name: 'Gate', status: 'waiting' }),
  });
  return room;
}

const roundsOf = (room) => rest(`games?select=id,round_number,status&room_id=eq.${room.id}&order=round_number.asc`);
async function rowOf(room, seat, roundNumber = 1) {
  const game = (await roundsOf(room)).find((g) => g.round_number === roundNumber);
  const rows = await rest(`game_players?select=marks,won&game_id=eq.${game.id}&player_id=eq.${SEATS[seat].playerId}`);
  return { marks: rows[0]?.marks.length ?? null, won: rows[0]?.won ?? null, round: game.status };
}

const browser = await chromium.launch();

/** One window signed in as a seat, whose network a gate can cut, hang or intercept. */
async function openWindow(seat, room, address = `/room/${room.join_code}`) { // null: opened, not sent anywhere yet
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // The first games open about twenty windows at once. On CI's two cores that
  // takes 24 to 33 seconds, and Playwright gives up on a page after 30.
  context.setDefaultNavigationTimeout(60_000);
  const w = { online: true, socketUp: true, deaf: false, hang: false, intercept: null, errors: [] };
  const sockets = new Set();
  // Once per window: a page that forgets its player must stay without one.
  await context.addInitScript((id) => {
    if (sessionStorage.getItem('gate:seated')) return;
    sessionStorage.setItem('gate:seated', '1');
    localStorage.setItem('callout:browser_id', id);
  }, SEATS[seat].browserId);
  await context.routeWebSocket(/:54399\//, (ws) => {
    if (!w.online || !w.socketUp) return void ws.close();
    const server = ws.connectToServer();
    server.onMessage((message) => { if (!w.deaf) ws.send(message); });
    sockets.add(ws);
  });
  await context.route(/:54399\/rest\//, async (route) => {
    if (w.hang) return; // never answered: a connection that died without closing
    if (!w.online || (await w.intercept?.(route.request())) === 'fail') return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => w.errors.push(err.message));
  const closeSockets = () => {
    for (const ws of sockets) ws.close();
    sockets.clear();
  };
  Object.assign(w, {
    page,
    goOffline: () => { w.online = false; closeSockets(); },
    goOnline: () => { w.online = true; },
    dropSocket: () => { w.socketUp = false; closeSockets(); },
    restoreSocket: () => { w.socketUp = true; },
    store: () => page.evaluate(() => {
      const s = window.__callout?.getState();
      return { round: s?.roundNumber ?? 0, marks: s?.myMarks.length ?? 0, winners: s?.winners.length ?? 0, others: Object.values(s?.others ?? {}).map((o) => o.marks.length) };
    }),
    squares: () => page.locator('.call-flip button').count(),
    tap: async (...cells) => {
      for (const cell of cells) await page.locator('.call-flip button').nth(cell).click({ timeout: 10_000 });
    },
    ready: () => page.locator('.call-flip button').first().waitFor({ timeout: 45_000 }),
    button: (name) => page.getByRole('button', { name }).first(),
    toasts: () => page.locator('[data-sonner-toast]').allInnerTexts(),
  });
  if (address !== null) await page.goto(`${APP}${address}`);
  return w;
}

async function startGame(seats, templateId, oddSettings) {
  const room = await makeRoom(templateId, oddSettings);
  const windows = await Promise.all(seats.map((seat) => openWindow(seat, room)));
  await windows[0].button('Start Game').click({ timeout: 45_000 });
  await Promise.all(windows.map((w) => w.ready()));
  await sleep(1500);
  return { room, windows };
}

const isProfileRead = (req) => req.method() === 'GET' && /game_players/.test(req.url()) && /display_name/.test(req.url());

const insert = async (table, row) => (await rest(table, { method: 'POST', body: JSON.stringify(row) }))[0];
/** True once `sign` is on screen; false as soon as the error page is, or after the wait. */
async function opens(w, sign) {
  const broke = w.page.getByText('Something Broke');
  await until(async () => (await sign.isVisible()) || (await broke.isVisible()), 45_000);
  return (await sign.isVisible()) && !(await broke.isVisible());
}

const GAMES = {
  async 'ordinary night'() {
    const { room, windows: [host, a, b] } = await startGame([0, 1, 2]);
    await Promise.all([a.tap(0, 1), b.tap(8)]);
    const late = await openWindow(3, room);
    await late.ready();
    gate('late joiner sees marks', await until(async () => (await late.store()).others.includes(2)));
    await sleep(900);
    await a.page.reload();
    await a.ready();
    gate('refresh keeps marks', (await a.store()).marks === 2, await a.store());
    await a.tap(2, 3, 4);
    await b.tap(0, 1, 2, 3, 4);
    const all = [host, a, b, late];
    const every = async (check) => (await Promise.all(all.map((w) => w.store()))).every(check);
    gate('both bingos on every screen', await until(() => every((s) => s.winners === 2)));
    await a.page.reload();
    await a.ready();
    await sleep(1500);
    const saved = await rowOf(room, 1);
    gate('winner refreshes and still wins', (await a.store()).winners === 2 && saved.won && saved.marks === 5, saved);
    await host.button(/New Round/).click();
    gate('new round on every screen', await until(() => every((s) => s.round === 2 && s.marks === 0)));
    await sleep(1600);
    await host.button(/End Night/).click();
    const confirm = host.page.getByRole('dialog').getByRole('button', { name: /End/ });
    await sleep(500);
    if (await confirm.count()) await confirm.first().click();
    gate('end night on every screen', await until(async () => (await Promise.all(all.map((w) => w.squares()))).every((n) => n === 0)));
    gate('no page errors', all.every((w) => w.errors.length === 0), all.flatMap((w) => w.errors));
  },

  async 'bingo in a 24s outage'() {
    const { room, windows: [friend, player] } = await startGame([0, 1]);
    await player.tap(0);
    await sleep(900);
    player.goOffline();
    await player.tap(1, 2, 3, 4);
    await sleep(24_000);
    player.goOnline();
    gate('bingo from a 24s outage is saved', await until(async () => {
      const row = await rowOf(room, 1);
      return row.won && row.marks === 5 && row.round === 'won';
    }), await rowOf(room, 1));
    // Past the 20.5s grace after which a friend's screen drops an unsaved win.
    await sleep(23_000);
    const seen = await friend.store();
    gate('friend still shows that bingo', seen.winners === 1 && seen.others[0] === 5, seen);
    await player.page.reload();
    await player.ready();
    gate('refresh after the outage keeps the board', (await player.store()).marks === 5, await player.store());
  },

  async 'bingo taken back in an outage'() {
    const { room, windows: [friend, player] } = await startGame([0, 2]);
    player.goOffline();
    await player.tap(0, 1, 2, 3, 4);
    await sleep(18_000);
    await player.tap(4);
    player.goOnline();
    await sleep(12_000);
    const row = await rowOf(room, 2);
    gate('bingo taken back offline stays taken back', !row.won && row.marks === 4 && (await friend.store()).winners === 0, row);
  },

  async 'host moves on during an outage'() {
    const { room, windows: [host, player] } = await startGame([0, 3]);
    player.goOffline();
    await player.tap(0, 1, 2, 3, 4);
    await sleep(17_000);
    await host.button(/New Round/).click();
    await sleep(1000);
    player.goOnline();
    gate('offline bingo still counts after New Round', await until(async () => {
      const row = await rowOf(room, 3);
      return row.won && row.marks === 5 && row.round === 'won';
    }), await rowOf(room, 3));
    gate('and the player joins the new round', await until(async () => (await player.store()).round === 2 && (await player.store()).marks === 0));
  },

  // The app rereads every row each 5 s, which quietly repairs a missed message.
  // Handy on a bad network, but it also hid a build whose live messages were
  // dead from every other game here. This friend can't reread, so what shows up
  // came over the live connection or not at all.
  async 'live messages alone'() {
    const { windows: [friend, player] } = await startGame([0, 1]);
    friend.intercept = async (req) => (isProfileRead(req) ? 'fail' : null);
    await player.tap(0, 1);
    gate('marks arrive over the live connection', await until(async () => (await friend.store()).others.includes(2)), await friend.store());
    await player.tap(2, 3, 4);
    gate('a bingo arrives over the live connection', await until(async () => (await friend.store()).winners === 1), await friend.store());
  },

  async 'requests that never answer'() {
    const { room, windows: [, player] } = await startGame([0, 1]);
    player.hang = true;
    await player.tap(0, 1);
    await sleep(3000);
    player.hang = false;
    gate('a hung save is abandoned and retried', await until(async () => (await rowOf(room, 1)).marks === 2, 20_000), await rowOf(room, 1));
  },

  async 'slow refresh'() {
    const { room, windows: [, player] } = await startGame([0, 2]);
    await player.tap(0, 1, 2, 6, 7, 8);
    await sleep(1200);
    player.intercept = async (req) => { if (isProfileRead(req)) await sleep(4000); };
    await player.page.reload();
    await sleep(2500);
    const early = await player.squares();
    await player.ready();
    const shown = (await player.store()).marks;
    await player.tap(20);
    await sleep(1500);
    gate('slow refresh never shows an empty board', early === 0 && shown === 6, { early, shown });
    gate('a tap after a slow refresh keeps the rest', (await rowOf(room, 2)).marks === 7, await rowOf(room, 2));
  },

  async 'failed refresh'() {
    const { room, windows: [, player] } = await startGame([0, 3]);
    await player.tap(0, 1, 2, 6, 7, 8);
    await sleep(1200);
    let lastRead = 0;
    player.intercept = async (req) => {
      if (!isProfileRead(req)) return null;
      lastRead = Date.now();
      return 'fail';
    };
    await player.page.reload();
    const retry = player.button('Try Again');
    const offered = await retry.waitFor({ timeout: 80_000 }).then(() => true, () => false);
    gate('failed refresh offers Try Again, not an empty board', offered && (await player.squares()) === 0);
    // Reconnecting can queue a second restore behind the first, which would bring
    // the board back by itself and take the button away mid-click. Its longest
    // pause is 8 s, so 10 s without a read means only the button is left.
    await until(() => Date.now() - lastRead > 10_000, 45_000);
    player.intercept = null;
    if (offered) await retry.click();
    await player.ready();
    gate('Try Again brings the board back', (await player.store()).marks === 6 && (await rowOf(room, 3)).marks === 6);
  },

  async 'start fails halfway'() {
    const room = await makeRoom();
    const [host, friend] = await Promise.all([openWindow(0, room), openWindow(1, room)]);
    let failures = 1;
    host.intercept = async (req) => (req.method() === 'PATCH' && /\/rooms/.test(req.url()) && failures-- > 0 ? 'fail' : null);
    await host.button('Start Game').click({ timeout: 45_000 });
    await sleep(4000);
    await host.button('Start Game').click();
    const playing = await until(async () => (await host.squares()) > 0 && (await friend.squares()) > 0);
    gate('Start works after a half-finished Start', playing && (await roundsOf(room)).length === 1, await roundsOf(room));
    await friend.tap(3);
    gate('and marks reach the host', await until(async () => (await host.store()).others.includes(1)));
  },

  async 'New Round while reconnecting'() {
    const { room, windows: [host, friend] } = await startGame([0, 2]);
    host.dropSocket();
    await sleep(800);
    await host.button(/New Round/).click();
    const moved = await until(async () => (await host.store()).round === 2, 3000);
    await host.button(/New Round|Starting/).click({ timeout: 500 }).catch(() => {}); // disabled: expected to refuse
    await sleep(3000);
    const rounds = await roundsOf(room);
    gate('New Round while reconnecting moves the host, once', moved && rounds.length === 2, rounds.map((r) => r.status));
    host.restoreSocket();
    await sleep(9000);
    const [h, f] = [await host.store(), await friend.store()];
    gate('host and friend end on the same round', h.round === 2 && f.round === 2, { host: h.round, friend: f.round });
  },

  // Two friends and a host who vanishes (#98). The app waits a full minute
  // before it offers the room to anyone, so this game does too.
  async 'host drops out'() {
    const { room, windows: [host, a, b, c] } = await startGame([0, 1, 2, 3]);
    const offered = (w) => w.button('Take Over').isVisible();
    const hosts = (w) => w.button('New Round').isVisible();
    const holder = async () => (await rest(`rooms?select=host_id,acting_host_id&id=eq.${room.id}`))[0];

    await host.page.context().close();
    await sleep(45_000);
    gate('nobody is offered the room early', !(await offered(a)) && !(await offered(b)));
    c.dropSocket();
    const both = await until(async () => (await offered(a)) && (await offered(b)), 30_000);
    gate('after a minute every friend is', both);
    gate('but not one who is reconnecting', !(await offered(c)));

    await Promise.all([a, b].map((w) => w.button('Take Over').click({ timeout: 5000 }).catch(() => {})));
    const settled = await until(async () => (await hosts(a)) !== (await hosts(b)) && !(await offered(a)) && !(await offered(b)));
    const { host_id, acting_host_id } = await holder();
    const [standIn, other, seat] = (await hosts(a)) ? [a, b, 1] : [b, a, 2];
    gate('two clicks at once make one host', settled && acting_host_id === SEATS[seat].playerId && host_id === SEATS[0].playerId);
    c.restoreSocket();

    await sleep(1200); // host clicks right after a takeover count as its double-click
    await standIn.button('New Round').click();
    const everyone = [a, b, c];
    gate('the stand-in starts a round for everyone', await until(async () =>
      (await Promise.all(everyone.map((w) => w.store()))).every((s) => s.round === 2), 25_000));

    const back = await openWindow(0, room);
    await back.ready();
    gate('the host returns to Take Back, not the controls', await until(() => back.button('Take Back').isVisible()) && !(await hosts(back)));
    // The stand-in misses the handover, then tries to start a round.
    standIn.dropSocket();
    await sleep(500);
    await back.button('Take Back').click();
    gate('Take Back returns the controls', await until(() => hosts(back)) && (await holder()).acting_host_id === null);
    await standIn.button('New Round').click({ timeout: 5000 }).catch(() => {});
    await sleep(2500);
    gate('a stand-in who missed that cannot start a round', (await roundsOf(room)).length === 2 && !(await hosts(standIn)), await standIn.toasts());
    gate('no page errors in the handover', [back, other, standIn, c].every((w) => w.errors.length === 0), [back, other, standIn, c].flatMap((w) => w.errors));
  },

  // A host who never closed their tab comes back after a friend ran the night.
  // The handover is written straight to the room here, to skip the minute.
  async 'old host comes back'() {
    const handTo = (room, seat) => rest(`rooms?id=eq.${room.id}`, { method: 'PATCH', body: JSON.stringify({ acting_host_id: seat && SEATS[seat].playerId }) });

    const rounds = async () => {
      const { room, windows: [host, friend] } = await startGame([0, 1]);
      host.dropSocket();
      await sleep(800);
      await host.button(/New Round/).click(); // saved, but its announcement waits
      await until(async () => (await friend.store()).round === 2);
      await friend.tap(0, 1);
      await sleep(1200);
      await handTo(room, 1);
      await friend.button('New Round').click({ timeout: 10_000 });
      await until(async () => (await friend.store()).round === 3);
      await friend.tap(2);
      host.restoreSocket();
      gate('an old host joins the round a stand-in started', await until(async () => (await host.store()).round === 3, 25_000));
      await sleep(3000);
      const now = await friend.store();
      gate('and pulls nobody back', now.round === 3 && now.marks === 1 && (await rowOf(room, 1, 2)).marks === 2 && (await rowOf(room, 1, 3)).marks === 1, now);
    };

    const calls = async () => {
      const { room, windows: [host, friend] } = await startGame([0, 2], undefined, { gameMode: 'traditional' });
      const made = async () => (await rest(`games?select=calls_made&room_id=eq.${room.id}`))[0].calls_made;
      const shown = (w) => w.page.evaluate(() => window.__callout.getState().calledCount);
      const call = async (w, n) => { await w.button('Call Next').click({ timeout: 10_000 }); await until(async () => (await made()) === n); };
      await call(host, 1);
      // Call Next stays disabled until its announcement is delivered.
      await until(() => host.button('Call Next').isEnabled());
      host.dropSocket();
      await sleep(800);
      await call(host, 2); // saved, but its announcement waits
      await until(async () => (await shown(friend)) === 2);
      await handTo(room, 2);
      await call(friend, 3);
      await call(friend, 4);
      host.restoreSocket();
      gate('an old host catches up on the calls', await until(async () => (await shown(host)) === 4, 25_000));
      gate('and a late call rewinds nobody', (await shown(friend)) === 4);
      await handTo(room, null);
      await call(host, 5);
      gate('calling carries on from there', (await made()) === 5 && await until(async () => (await shown(friend)) === 5), await made());
    };

    await Promise.all(Object.entries({ rounds, calls }).map(([part, play]) =>
      play().catch((err) => gate(`old host comes back: ${part}`, false, { error: err.message.split('\n')[0] }))));
  },

  // The socket dies between a message leaving and the server's answer. Nothing
  // ever answers that send, so Call Next stayed gray until a refresh and the
  // message was lost (decision 0014).
  async 'drop right after a call'() {
    const { room, windows: [host, friend] } = await startGame([0, 1], undefined, { gameMode: 'traditional' });
    const made = async () => (await rest(`games?select=calls_made&room_id=eq.${room.id}`))[0].calls_made;
    const shown = (w) => w.page.evaluate(() => window.__callout.getState().calledCount);
    host.deaf = true; // still connected, but no answers get back
    await host.button('Call Next').click({ timeout: 10_000 });
    await until(async () => (await made()) === 1);
    await sleep(500);
    gate('the host sees a saved call before its answer', (await shown(host)) === 1, await shown(host));
    host.dropSocket();
    gate('Call Next comes back after a drop', await until(() => host.button('Call Next').isEnabled(), 5000));
    host.deaf = false;
    host.restoreSocket();
    await host.button('Call Next').click({ timeout: 5000 }).catch(() => {});
    gate('and the next call reaches everyone', await until(async () => (await made()) === 2 && (await shown(host)) === 2 && (await shown(friend)) === 2, 20_000), [await made(), await shown(host), await shown(friend)]);
    gate('no page errors after that drop', [host, friend].every((w) => w.errors.length === 0), [host, friend].flatMap((w) => w.errors));
  },

  // Who was first, when two players finish together (#95). Each part holds one
  // request back so the two really overlap.
  async 'win places'() {
    const isClaim = (req) => /rpc\/claim_win/.test(req.url());
    const isRetract = (req) => /rpc\/retract_win/.test(req.url());
    const hold = () => { let release; const wait = new Promise((resolve) => { release = resolve; }); return { wait, release }; };
    const placesOf = async (room) => {
      const [game] = await rest(`games?select=id,status,win_pattern&room_id=eq.${room.id}`);
      const rows = await rest(`game_players?select=player_id,finish_position,win_pattern&won=eq.true&game_id=eq.${game.id}&order=finish_position.asc`);
      return { status: game.status, pattern: game.win_pattern, order: rows.map((r) => r.player_id), places: rows.map((r) => r.finish_position), patterns: rows.map((r) => r.win_pattern) };
    };
    const order = (w) => w.page.evaluate(() => window.__callout.getState().winners.map((x) => x.playerId));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // Buttons, not squares: Free is not one, so the column skips a number after it.
    const [ROW, COLUMN] = [[0, 1, 2, 3, 4], [0, 5, 10, 14, 19]];
    const id = (seat) => SEATS[seat].playerId;

    const together = async () => {
      const { room, windows: [host, a, b] } = await startGame([0, 1, 2]);
      const slow = hold();
      a.intercept = async (req) => { if (isClaim(req)) await slow.wait; };
      await Promise.all([a.tap(...ROW.slice(0, 4)), b.tap(...COLUMN.slice(0, 4))]);
      await a.tap(4); // finishes first on screen, but is saved second
      await b.tap(19);
      await until(async () => (await placesOf(room)).order.length === 1);
      slow.release();
      const want = [id(2), id(1)];
      gate('two bingos at once get first and second', await until(async () => same((await placesOf(room)).order, want)) && same((await placesOf(room)).places, [1, 2]), await placesOf(room));
      const screens = async () => Promise.all([host, a, b].map(order));
      gate('and every screen agrees', await until(async () => (await screens()).every((o) => same(o, want)), 3000), await screens());
      const saved = await placesOf(room);
      gate('each keeps their own pattern', saved.pattern === 'column' && same(saved.patterns, ['column', 'row']), saved);
    };

    // First place lets go just as second place wins, in either order.
    const handover = (late) => async () => {
      const { room, windows: [a, b] } = await startGame([0, 1]);
      await a.tap(...ROW);
      await until(async () => (await placesOf(room)).status === 'won');
      await b.tap(...COLUMN.slice(0, 4));
      const slow = hold();
      const [held, heldWindow] = late === 'take-back' ? [isRetract, a] : [isClaim, b];
      heldWindow.intercept = async (req) => { if (held(req)) await slow.wait; };
      await Promise.all([a.tap(4), b.tap(19)]);
      await sleep(1500);
      slow.release();
      const good = (p) => p.status === 'won' && p.pattern === 'column' && same(p.order, [id(1)]) && same(p.places, [1]);
      gate(`second is first when the ${late} lands last`, await until(async () => good(await placesOf(room))), await placesOf(room));
      gate(`and both screens agree (${late})`, await until(async () => same(await order(a), [id(1)]) && same(await order(b), [id(1)]), 8000));
    };

    // The database saves the win, but the answer never gets back.
    const twice = async () => {
      const { room, windows: [a, b] } = await startGame([0, 2]);
      let lost = 0;
      a.intercept = async (req) => {
        if (!isClaim(req) || lost++ > 0) return null;
        await fetch(req.url(), { method: 'POST', headers: await req.allHeaders(), body: req.postData() });
        return 'fail';
      };
      await a.tap(...ROW);
      await b.tap(...COLUMN);
      gate('a win saved twice keeps its place', await until(async () => lost > 1 && same((await placesOf(room)).order, [id(0), id(2)])) && same((await placesOf(room)).places, [1, 2]), { tries: lost, ...(await placesOf(room)) });
    };

    // The app gives up on a save after 10 s, but it can still reach the database.
    const ghost = async () => {
      const { room, windows: [a, b] } = await startGame([0, 3]);
      let stuck = null;
      a.intercept = async (req) => {
        if (!isClaim(req) || stuck) return null;
        stuck = { method: 'POST', headers: await req.allHeaders(), body: req.postData() };
        stuck.url = req.url();
        return 'fail';
      };
      await a.tap(...ROW);
      await until(async () => stuck !== null);
      // The round never stopped being active here, so only the take-back's own
      // answer says it was saved. The friend hears of it separately.
      const takenBack = a.page.waitForResponse((res) => isRetract(res.request()) && res.ok());
      await a.tap(4);
      await takenBack;
      gate('a win taken back leaves the other screen', await until(async () => (await order(b)).length === 0), await order(b));
      await fetch(stuck.url, stuck);
      await sleep(1000); // long enough for a revived win to reach the other screen
      const [row, seen] = [await rowOf(room, 0), await order(b)];
      gate('a late save cannot bring back a win', !row.won && row.round === 'active' && row.marks === 4 && seen.length === 0, { ...row, seen });
    };

    await Promise.all(Object.entries({ together, ghost, 'late take-back': handover('take-back'), 'late win': handover('win'), twice }).map(([part, play]) =>
      play().catch((err) => gate(`win places: ${part}`, false, { error: err.message.split('\n')[0] }))));
  },

  // The same, before the first round and after the last one.
  async 'host drops out of the lobby'() {
    const room = await makeRoom();
    const [host, a, b] = await Promise.all([openWindow(0, room), openWindow(1, room), openWindow(2, room)]);
    await a.page.getByText('3 here').first().waitFor({ timeout: 45_000 });
    await host.page.context().close();
    const take = a.button('Take Over');
    gate('the lobby offers the room too', await take.waitFor({ timeout: 75_000 }).then(() => true, () => false));
    // Start Game appears right under the pointer; a double-click must not press it.
    await take.click();
    await a.button('Start Game').click({ timeout: 900 }).catch(() => {});
    await sleep(1500);
    gate('a double-click only takes over', (await roundsOf(room)).length === 0);
    await a.button('Start Game').click({ timeout: 10_000 });
    gate('and the stand-in starts the night', await until(async () => (await a.squares()) > 0 && (await b.squares()) > 0));
    await a.button('End Night').click();
    gate('and ends it, keeping Play Again', await until(() => a.button('Play Again').isVisible()) && !(await b.button('Play Again').isVisible()));
    const back = await openWindow(0, room);
    gate('Game Over offers Take Back', await until(() => back.button('Take Back').isVisible(), 45_000));
    await back.button('Take Back').click();
    gate('which moves Play Again', await until(async () => (await back.button('Play Again').isVisible()) && !(await a.button('Play Again').isVisible())));
  },

  // What a link may do to the person who opens it, and leaving a shared PC.
  async 'links and signing out'() {
    const stored = (w, key) => w.page.evaluate((k) => localStorage.getItem(k), key);

    const signInError = async () => {
      const w = await openWindow(0, null, '/?error=x&error_description=Call+555');
      await until(() => !w.page.url().includes('error'), 45_000);
      await sleep(1000);
      gate('a link cannot show its own sign-in error', (await w.toasts()).length === 0 && !w.page.url().includes('555'), await w.toasts());
      // As if this tab had left for Discord and come back with an error.
      await w.page.evaluate(() => sessionStorage.setItem('callout:signing-in', '1'));
      await w.page.goto(`${APP}/?error=access_denied&error_description=Call+555`);
      const shown = await until(async () => (await w.toasts()).length > 0, 45_000);
      gate('a real one is told in our words', shown && !(await w.toasts()).join().includes('555'), await w.toasts());
    };

    const draft = async () => {
      const [card] = await rest('card_templates?select=id,creator_id&name=eq.Friday%20Squad%20Night');
      const w = await openWindow(SEATS.findIndex((s) => s.playerId === card.creator_id), null, '/library');
      const squares = async () => JSON.parse((await stored(w, 'callout:card-draft')) ?? '{}').set?.length ?? 0;
      await w.button(/^Randomize /).click({ timeout: 45_000 });
      await until(async () => (await squares()) > 0);
      await w.button(/^Remove /).first().click({ timeout: 5000 }).catch(() => {});
      const before = await stored(w, 'callout:card-draft');
      await w.page.goto(`${APP}/library?card=${card.id}`);
      const offered = await until(() => w.button('Undo').isVisible(), 45_000);
      gate('a card link offers the unsaved card back', offered && (await stored(w, 'callout:card-draft')) !== before);
      await w.button('Undo').click({ timeout: 10_000 });
      gate('and Undo restores it', await until(async () => (await stored(w, 'callout:card-draft')) === before, 3000));
    };

    // The mock has no Discord, so this window's login is dressed up as one.
    const signOut = async () => {
      const found = await rest('rpc/get_my_player', { method: 'POST', body: JSON.stringify({ p_browser_id: SEATS[3].browserId }) });
      const player = Array.isArray(found) ? found[0] : found;
      const w = await openWindow(3, null, null);
      let linked = true;
      let signedOutWith = null;
      await w.page.route(/:54399\/auth\/v1\//, async (route) => {
        if (route.request().url().includes('/logout')) {
          signedOutWith = new URL(route.request().url()).searchParams.get('scope');
          linked = false;
          return route.continue();
        }
        const res = await route.fetch();
        const body = await res.json();
        if (linked && body.user) {
          Object.assign(body.user, { is_anonymous: false, app_metadata: { provider: 'discord' }, user_metadata: { full_name: 'Tester' } });
        }
        return route.fulfill({ response: res, json: body });
      });
      const answer = (rows) => (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: rows });
      await w.page.route(/rpc\/get_login_player/, answer([player]));
      // The mock hands an unknown browser someone else's player; the real one has none.
      await w.page.route(/rpc\/get_my_player/, answer([]));
      await w.page.goto(APP); // signs in; the next load finds the saved login
      await until(async () => (await w.page.context().cookies()).some((c) => c.name.startsWith('sb-')), 45_000);
      await w.page.evaluate(() => localStorage.setItem('callout:last_room', JSON.stringify({ code: 'GAME22', name: 'Gate', savedAt: new Date().toISOString() })));
      await w.page.goto(`${APP}/leaderboard`);
      await w.button('Edit profile').click({ timeout: 45_000 });
      await w.button('Sign Out').click({ timeout: 5000 });
      await w.page.waitForURL(`${APP}/`, { timeout: 45_000 });
      // The mock then signs in anonymously, as a stranger who is asked for a name.
      const stranger = await opens(w, w.page.getByRole('dialog'));
      gate('Sign Out leaves this browser with no player', stranger && !(await w.button('Edit profile').isVisible()));
      gate('and forgets the player and last room, here only',
        (await stored(w, 'callout:last_room')) === null && (await stored(w, 'callout:browser_id')) !== player.browser_id && signedOutWith === 'local',
        { signedOutWith });
    };

    await Promise.all(Object.entries({ signInError, draft, signOut }).map(([part, play]) =>
      play().catch((err) => gate(`links and signing out: ${part}`, false, { error: err.message.slice(0, 1500) }))));
  },

  // JSON columns hold whatever was written to them. One odd row must cost one
  // square or one color, never the page it is drawn on.
  async 'odd saved data'() {
    const [fixture] = await rest('card_templates?select=*&name=eq.Friday%20Squad%20Night');
    const card = { ...fixture };
    delete card.id; // the copy gets its own
    const oddStyles = { cardBg: { toString: null }, legend: [null, ...fixture.styles.legend] };
    const oddCard = await insert('card_templates', {
      ...card, name: 'Odd Card', saved: true, styles: oddStyles, items: [null, { text: 5 }, { text: { a: 1 } }, ...fixture.items],
    });

    const home = async () => {
      const w = await openWindow(0, null, '/');
      gate('Home opens with an odd saved card', await opens(w, w.page.locator(`[data-saved-card="${oddCard.id}"]`)));
    };

    const history = async () => {
      const night = await makeRoom(oddCard.id);
      const game = await insert('games', {
        room_id: night.id, round_number: 1, status: 'won', seed: 'odd', call_list: [], calls_made: 0, started_at: '2099-01-01T00:00:00Z',
      });
      const squares = [null, { text: { a: 1 } }, ...Array.from({ length: 23 }, (_, i) => ({ text: `Square ${i}` }))];
      await insert('game_players', { game_id: game.id, player_id: SEATS[3].playerId, card_data: squares, marks: 5, won: false });
      const w = await openWindow(3, null, '/history');
      gate('History opens a night with odd squares and marks', await opens(w, w.page.getByText('Square 22')));
    };

    const start = async () => {
      const { windows: [host] } = await startGame([0, 2], oddCard.id); // Start needs two players
      gate('a round starts on an odd card', (await host.squares()) === 24);
      await host.page.reload();
      gate('and survives a refresh', await opens(host, host.page.locator('.call-flip button').first()));
    };

    const live = async () => {
      const { room, windows: [host, friend] } = await startGame([0, 1]);
      await friend.tap(0, 1);
      await until(async () => (await rowOf(room, 1)).marks === 2);
      const words = () => friend.page.locator('.call-flip button').allInnerTexts();
      const before = await words();
      const [game] = await roundsOf(room);
      const mine = `game_players?game_id=eq.${game.id}&player_id=eq.${SEATS[1].playerId}`;
      const setCard = (card_data) => rest(mine, { method: 'PATCH', body: JSON.stringify({ card_data }) });
      for (const [what, odd] of [['not a list', {}], ['all blanks', Array(25).fill(null)]]) {
        await setCard(odd);
        await sleep(7000); // longer than one catch-up read
        gate(`host board survives a friend's card that is ${what}`, (await host.squares()) === 24 && (await host.store()).others.includes(2));
        await friend.page.reload();
        await friend.ready().catch(() => {});
        gate(`friend refreshes onto the same card when it is ${what}`, (await friend.store()).marks === 2 && JSON.stringify(await words()) === JSON.stringify(before));
      }
      gate('and the marks are still saved', (await rowOf(room, 1)).marks === 2, await rowOf(room, 1));
    };

    const rules = async () => {
      const lobby = await openWindow(0, await makeRoom(undefined, { winPatterns: {} }));
      gate('the lobby opens when the win patterns are not a list', await opens(lobby, lobby.button('Start Game')));
      const { windows: [host, friend] } = await startGame([0, 3], undefined, { winPatterns: {} });
      await friend.tap(0, 1, 2, 3, 4);
      gate('and a row still wins that night', await until(async () => (await host.store()).winners === 1), await host.store());
    };

    const calls = async () => {
      const { room, windows: [host, friend] } = await startGame([0, 3]);
      await friend.tap(0, 1);
      await until(async () => (await rowOf(room, 3)).marks === 2);
      const order = () => friend.page.evaluate(() => JSON.stringify(window.__callout.getState().callList));
      const before = await order();
      const [game] = await roundsOf(room);
      await rest(`games?id=eq.${game.id}`, { method: 'PATCH', body: JSON.stringify({ call_list: {} }) });
      await Promise.all([host, friend].map((w) => w.page.reload()));
      const open = await Promise.all([host, friend].map((w) => opens(w, w.page.locator('.call-flip button').first())));
      gate('the board opens when the call list is not a list', open.every(Boolean), open);
      gate('and the call order and marks are unchanged', (await order()) === before && (await friend.store()).marks === 2);
    };

    try {
      // Each part reports for itself, so one failing does not hide the others.
      await Promise.all(Object.entries({ home, history, start, live, rules, calls }).map(([part, play]) =>
        play().catch((err) => gate(`odd saved data: ${part}`, false, { error: err.message.split('\n')[0] }))));
    } finally {
      await rest(`card_templates?id=eq.${oddCard.id}`, { method: 'PATCH', body: JSON.stringify({ saved: false }) });
    }
  },
};

// `node boards-and-rounds.mjs "odd saved data"` plays only that one.
const only = process.argv[2];
if (only && !GAMES[only]) throw new Error(`No game called "${only}"`);
// These wait for the others: on CI's two cores, more windows at once make the
// timed games miss their clicks.
const LAST = ['links and signing out', 'host drops out', 'host drops out of the lobby', 'old host comes back', 'drop right after a call', 'win places'];
async function playAll(names) {
  await Promise.all(names.filter((name) => !only || name === only).map(async (name) => {
    try {
      await GAMES[name]();
    } catch (err) {
      gate(name, false, { error: err.message.split('\n')[0] });
    }
  }));
}
await playAll(Object.keys(GAMES).filter((name) => !LAST.includes(name)));
await playAll(LAST);
await browser.close();
process.exit(failed ? 1 : 0);
