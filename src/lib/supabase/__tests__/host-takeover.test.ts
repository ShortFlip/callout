import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SUPABASE_STAND_INS } from './supabase-stand-ins';

/*
 * take_host, run on real Postgres (PGlite), because the mock Supabase only
 * imitates it. PGlite has one connection, so the row lock itself is not
 * exercised here; what is proven is that a second click against the old host
 * never wins.
 */

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');
const FILE = '20270101000000_host_takeover.sql';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOST = { auth: id(1), player: id(11) };
const JESS = { auth: id(2), player: id(12) };
const MARCO = { auth: id(3), player: id(13) };
const STRANGER = { auth: id(4), player: id(14) };
const ROOM = id(21);

let db: PGlite;

async function take(who: { auth: string } | null, expected: string, room = ROOM) {
  await db.exec(`set test.uid = '${who?.auth ?? ''}'; set role ${who ? 'authenticated' : 'anon'};`);
  try {
    const { rows } = await db.query<{ host: string | null }>(`select public.take_host('${room}', '${expected}') as host`);
    return rows[0].host;
  } catch (err) {
    return (err as { code?: string }).code;
  } finally {
    await db.exec('reset role; reset test.uid;');
  }
}
async function room() {
  const { rows } = await db.query<{ host_id: string; acting_host_id: string | null }>(
    `select host_id, acting_host_id from public.rooms where id = '${ROOM}'`,
  );
  return rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STAND_INS);
  const people = [HOST, JESS, MARCO, STRANGER];
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    if (file === '20261231000000_friends_only.sql') {
      for (const [n, p] of people.entries()) {
        await db.exec(`
          insert into auth.users values ('${p.auth}', false);
          insert into auth.identities values ('${p.auth}', 'discord', 'd-${n}', '{}');
          insert into public.players (id, browser_id, auth_id, display_name) values ('${p.player}', 'b-${n}', '${p.auth}', 'P${n}');`);
      }
    }
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  await db.exec(`update public.friends set approved = false where auth_id = '${STRANGER.auth}'`);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    delete from public.rooms;
    insert into public.rooms (id, host_id, join_code) values ('${ROOM}', '${HOST.player}', 'ABCDEF');`);
});

describe('take_host', () => {
  it('hands the room to a friend and leaves the original host on record', async () => {
    expect(await take(JESS, HOST.player)).toBe(JESS.player);
    expect(await room()).toEqual({ host_id: HOST.player, acting_host_id: JESS.player });
  });

  it('lets only the first of two clicks win, and tells the second who did', async () => {
    await take(JESS, HOST.player);
    expect(await take(MARCO, HOST.player)).toBe(JESS.player);
    expect((await room()).acting_host_id).toBe(JESS.player);
  });

  it('answers a repeated click the same way', async () => {
    await take(JESS, HOST.player);
    expect(await take(JESS, HOST.player)).toBe(JESS.player);
    expect(await take(JESS, JESS.player)).toBe(JESS.player);
  });

  it('gives the room back to the original host', async () => {
    await take(JESS, HOST.player);
    expect(await take(HOST, JESS.player)).toBe(HOST.player);
    expect((await room()).acting_host_id).toBeNull();
  });

  it('can pass from one stand-in to another', async () => {
    await take(JESS, HOST.player);
    expect(await take(MARCO, JESS.player)).toBe(MARCO.player);
  });

  it('refuses a signed-out caller and a login that is not approved', async () => {
    expect(await take(null, HOST.player)).toBe('42501');
    expect(await take(STRANGER, HOST.player)).toBe('42501');
    expect((await room()).acting_host_id).toBeNull();
  });

  it('answers null for a room that does not exist', async () => {
    expect(await take(JESS, HOST.player, id(99))).toBeNull();
  });

  it('is safe to apply twice without losing who is hosting', async () => {
    await take(JESS, HOST.player);
    await db.exec(readFileSync(join(MIGRATIONS, FILE), 'utf8'));
    expect((await room()).acting_host_id).toBe(JESS.player);
  });
});
