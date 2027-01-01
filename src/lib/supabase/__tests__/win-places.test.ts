import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, migratedDb } from './supabase-stand-ins';

/*
 * claim_win and retract_win on real Postgres (PGlite), as a signed-in friend.
 * PGlite has one connection, so the round lock itself is not exercised here;
 * what is proven is every order the lock can put two calls in.
 */

const FILE = '20270102000000_win_places.sql';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AMY = { auth: id(1), player: id(11) };
const BOB = { auth: id(2), player: id(12) };
const CAT = { auth: id(3), player: id(13) };
const STRANGER = { auth: id(4), player: id(14) };
const GAME = id(31);

let db: PGlite;

async function call<T>(sql: string, who = AMY): Promise<T | string | undefined> {
  await db.exec(`set test.uid = '${who.auth}'; set role authenticated;`);
  try {
    return (await db.query<{ v: T }>(`select ${sql} as v`)).rows[0].v;
  } catch (err) {
    return (err as { code?: string }).code;
  } finally {
    await db.exec('reset role; reset test.uid;');
  }
}
const claim = (p: typeof AMY, pattern = 'row', marks = '[0,1,2]', as = p, claimId = id(50)) =>
  call<number | null>(`public.claim_win('${GAME}', '${p.player}', '${pattern}', '${marks}', 1000, '${claimId}')`, as);
const retract = (p: typeof AMY, marks = 'null', claimId?: string) =>
  call(`public.retract_win('${GAME}', '${p.player}', ${marks === 'null' ? 'null' : `'${marks}'`}, ${claimId ? `'${claimId}'` : 'null'})`, p);

async function round() {
  const { rows: [game] } = await db.query<{ status: string; win_pattern: string | null; ended: boolean }>(
    `select status, win_pattern, ended_at is not null as ended from public.games where id = '${GAME}'`);
  const { rows } = await db.query<{ player_id: string; finish_position: number }>(
    `select player_id, finish_position from public.game_players where game_id = '${GAME}' and won order by finish_position`);
  return { ...game, winners: rows.map((r) => [r.player_id, r.finish_position]) };
}
const rowOf = async (p: typeof AMY) => (await db.query<Record<string, unknown>>(
  `select won, marks, finish_position, bingo_time_ms, win_pattern from public.game_players where player_id = '${p.player}'`)).rows[0];

beforeAll(async () => {
  db = await migratedDb([AMY, BOB, CAT, STRANGER]);
  await db.exec(`update public.friends set approved = false where auth_id = '${STRANGER.auth}'`);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    delete from public.rooms;
    insert into public.rooms (id, host_id, join_code) values ('${id(21)}', '${AMY.player}', 'ABCDEF');
    insert into public.games (id, room_id, round_number, seed) values ('${GAME}', '${id(21)}', 1, 's');
    ${[AMY, BOB, CAT].map((p) => `insert into public.game_players (game_id, player_id) values ('${GAME}', '${p.player}');`).join('\n')}`);
});

describe('claim_win', () => {
  it('gives places in the order wins arrive, and the round follows the first', async () => {
    expect(await claim(BOB, 'column')).toBe(1);
    expect(await claim(AMY, 'row')).toBe(2);
    expect(await round()).toEqual({ status: 'won', win_pattern: 'column', ended: true, winners: [[BOB.player, 1], [AMY.player, 2]] });
    expect(await rowOf(AMY)).toMatchObject({ win_pattern: 'row', marks: [0, 1, 2], bingo_time_ms: 1000 });
  });

  it('answers a repeat with the same place', async () => {
    await claim(AMY);
    await claim(BOB);
    expect(await claim(AMY, 'column')).toBe(1);
    expect((await round()).winners).toEqual([[AMY.player, 1], [BOB.player, 2]]);
    expect((await rowOf(AMY)).win_pattern).toBe('row');
  });

  it('answers null when the player has no row yet, and leaves the round alone', async () => {
    await db.exec(`delete from public.game_players where player_id = '${CAT.player}'`);
    expect(await claim(CAT)).toBeNull();
    expect((await round()).status).toBe('active');
  });

  it('counts a win that arrives after the host closed the round', async () => {
    await db.exec(`update public.games set status = 'cancelled', ended_at = now() where id = '${GAME}'`);
    expect(await claim(AMY)).toBe(1);
    expect((await round()).status).toBe('won');
  });

  it('puts right two first places left by the version before it', async () => {
    await db.exec(`
      update public.game_players set won = true, finish_position = 1 where player_id in ('${AMY.player}', '${BOB.player}');
      update public.games set status = 'won', win_pattern = 'diagonal' where id = '${GAME}';`);
    expect(await claim(CAT)).toBe(3);
    const after = await round();
    expect(after.winners.map(([, place]) => place)).toEqual([1, 2, 3]);
    expect(after.win_pattern).toBe('diagonal');
  });
});

describe('retract_win', () => {
  it('moves second place up, with their own pattern', async () => {
    await claim(AMY, 'row');
    await claim(BOB, 'column');
    await retract(AMY, '[0,1]');
    expect(await round()).toEqual({ status: 'won', win_pattern: 'column', ended: true, winners: [[BOB.player, 1]] });
    expect(await rowOf(AMY)).toEqual({ won: false, marks: [0, 1], finish_position: null, bingo_time_ms: null, win_pattern: null });
  });

  it('ends the same way when the take-back lands before the second win', async () => {
    await claim(AMY, 'row');
    await retract(AMY);
    expect(await round()).toEqual({ status: 'active', win_pattern: null, ended: false, winners: [] });
    await claim(BOB, 'column');
    expect(await round()).toEqual({ status: 'won', win_pattern: 'column', ended: true, winners: [[BOB.player, 1]] });
  });

  it('keeps the saved marks when none are sent', async () => {
    await claim(AMY);
    await retract(AMY);
    expect((await rowOf(AMY)).marks).toEqual([0, 1, 2]);
  });

  it('never reopens a round the host closed', async () => {
    await db.exec(`update public.games set status = 'cancelled' where id = '${GAME}'`);
    await retract(AMY);
    expect((await round()).status).toBe('cancelled');
  });
});

describe('a request that arrives after the app gave up on it', () => {
  const [FIRST, SECOND] = [id(51), id(52)];

  it('cannot bring back a win that was taken back', async () => {
    await retract(AMY, '[0,1]', FIRST);
    expect(await claim(AMY, 'row', '[0,1,2]', AMY, FIRST)).toBeNull();
    expect(await round()).toMatchObject({ status: 'active', winners: [] });
    expect((await rowOf(AMY)).marks).toEqual([0, 1]);
  });

  it('cannot erase a win made since', async () => {
    await claim(AMY, 'row', '[0,1,2]', AMY, FIRST);
    await retract(AMY, '[0,1]', FIRST);
    expect(await claim(AMY, 'row', '[0,1,2]', AMY, SECOND)).toBe(1);
    await retract(AMY, '[0,1]', FIRST);
    expect(await round()).toMatchObject({ status: 'won', winners: [[AMY.player, 1]] });
    expect((await rowOf(AMY)).marks).toEqual([0, 1, 2]);
  });
});

describe('both', () => {
  it('do nothing for a login that is not approved', async () => {
    expect(await claim(AMY, 'row', '[]', STRANGER)).toBeNull();
    expect((await round()).winners).toEqual([]);
  });

  it('are safe to apply twice', async () => {
    await claim(AMY, 'column');
    await db.exec(readFileSync(join(MIGRATIONS, FILE), 'utf8'));
    expect(await round()).toMatchObject({ win_pattern: 'column', winners: [[AMY.player, 1]] });
  });
});
