// Opens the live site in a real browser right after a deploy and says whether
// it works. deploy.yml rolls back on `broken`.
//
//   node scripts/gates/live-check.mjs [url]
//
// Prints `RESULT <ok|broken|database>` (and writes result= and detail= to
// GITHUB_OUTPUT). Exit 0 only for ok. A crash of this script prints no RESULT,
// and deploy.yml must not roll back on that: it says nothing about the site.
//
// Read-only on purpose: signed out, no clicks, no typing. It therefore stops at
// the Discord wall and cannot see a bug that needs a signed-in game (0008).
//
// Env: EXPECT_BUILD_ID  the build that should be live. Without it, a check that
//                       runs before Cloudflare has switched over would pass on
//                       the OLD version and prove nothing.
//      SUPABASE_URL, SUPABASE_ANON_KEY  to tell "app broken" from "database down".
//      CHECK_TRIES, CHECK_PAUSE_MS      shortened by hand when testing this file.

import { execSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const SITE = (process.argv[2] ?? 'https://callout.ryannlorenzo.workers.dev').replace(/\/+$/, '');
const TRIES = Number(process.env.CHECK_TRIES ?? 5);
const PAUSE_MS = Number(process.env.CHECK_PAUSE_MS ?? 10_000);
const PAGES = ['/', '/library', '/history', '/leaderboard'];
// The hyphen matters: no generated room code has one, so this never exists.
const MISSING_ROOM = '/room/NO-ROOM';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = (url, headers = {}) =>
  fetch(url, { headers: { 'cache-control': 'no-cache', ...headers }, signal: AbortSignal.timeout(15_000) });

async function buildProblem() {
  const expected = process.env.EXPECT_BUILD_ID?.trim();
  if (!expected) return null;
  const res = await get(`${SITE}/BUILD_ID?${Date.now()}`);
  const live = (await res.text()).trim().slice(0, 40);
  return res.ok && live === expected ? null : `build ${expected} is not live yet (HTTP ${res.status})`;
}

/** Null when the page reaches the Discord wall with nothing failing on the way. */
async function pageProblem(browser, pathname) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (err) => problems.push(`script error: ${err.message.split('\n')[0]}`));
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().startsWith(`${SITE}/_next/`)) problems.push(`a site file returned ${res.status()}`);
    });
    const res = await page.goto(SITE + pathname, { timeout: 20_000 });
    if (res.status() !== 200) return `${pathname} returned ${res.status()}`;
    // The server's HTML never contains the wall: it appears only once the
    // scripts have run, which is why a plain 200 is not enough.
    const wall = page.getByRole('button', { name: 'Sign in with Discord' });
    const shown = await wall.waitFor({ timeout: 15_000 }).then(() => true, () => false);
    if (!shown) problems.unshift('the sign-in screen never appeared');
    return problems.length ? `${pathname}: ${problems.slice(0, 3).join('; ')}` : null;
  } catch (err) {
    return `${pathname}: ${err.message.split('\n')[0]}`;
  } finally {
    await context.close();
  }
}

/** The one check that reaches the database: a 404 needs a successful "no such room". */
async function roomProblem() {
  const res = await get(SITE + MISSING_ROOM);
  return res.status === 404 ? null : `a room that does not exist returned ${res.status} instead of 404`;
}

async function databaseIsDown() {
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: key } = process.env;
  if (!url || !key) return false;
  try {
    // The keepalive's query: only `id` is readable with the public key.
    const res = await get(`${url.replace(/\/+$/, '')}/rest/v1/players?select=id&limit=1`, {
      apikey: key,
      authorization: `Bearer ${key}`,
    });
    return !res.ok;
  } catch {
    return true;
  }
}

const settle = (promise) => promise.catch((err) => `request failed: ${err.message}`);

async function checkOnce(browser) {
  const build = await settle(buildProblem());
  if (build) return { app: [build], room: null };
  const [room, ...pages] = await Promise.all([settle(roomProblem()), ...PAGES.map((p) => pageProblem(browser, p))]);
  return { app: pages.filter(Boolean), room };
}

function finish(result, detail) {
  // One line, so a page's error text cannot add outputs of its own.
  const line = detail.replace(/\s+/g, ' ').slice(0, 600);
  console.log(`RESULT ${result}${line ? `: ${line}` : ''}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `result=${result}\ndetail=${line}\n`);
  process.exitCode = result === 'ok' ? 0 : 1;
}

// Playwright comes from the global @playwright/cli, as in boards-and-rounds.mjs.
const globalModules = execSync('npm root -g', { encoding: 'utf8' }).trim();
const { chromium } = createRequire(path.join(globalModules, '@playwright', 'cli', 'package.json'))('playwright');
const browser = await chromium.launch();

let last;
for (let attempt = 1; attempt <= TRIES; attempt++) {
  last = await checkOnce(browser);
  const problems = [...last.app, last.room].filter(Boolean);
  console.log(`try ${attempt}/${TRIES}: ${problems.length ? problems.join(' | ') : 'all good'}`);
  if (!problems.length) break;
  if (attempt < TRIES) await sleep(PAUSE_MS);
}
await browser.close();

if (last.app.length) finish('broken', [...last.app, last.room].filter(Boolean).join(' | '));
// Only the database-backed check failed. An older version would fail the same
// way with Supabase down, so that case must not roll back.
else if (last.room) finish((await databaseIsDown()) ? 'database' : 'broken', last.room);
else finish('ok', '');
