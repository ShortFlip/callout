import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

/*
 * The friends-only rules, run for real. The mock Supabase has no row level
 * security, so it cannot tell a locked table from an open one; PGlite is
 * actual Postgres in WebAssembly, and every migration is applied to it in
 * order. Supabase's own pieces (auth, storage, realtime) are stand-ins here,
 * so this proves the policies and grants, not Supabase's servers.
 */

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');
const FRIENDS_ONLY = '20261231000000_friends_only.sql';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAN = { auth: id(1), player: id(11) };
const JESS = { auth: id(2), player: id(12) };
const STRANGER = { auth: id(3) };
const ANONYMOUS = { auth: id(4), player: id(14) };
const ROOM = id(21);
const GAME = id(31);
const CARD = id(41);
const TAG = id(51);
const ITEM = id(61);

const SUPABASE_STAND_INS = `
  create role anon; create role authenticated; create role service_role bypassrls;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema storage; create schema realtime;
  grant usage on schema auth, storage, realtime to anon, authenticated;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
  create table auth.identities (
    user_id uuid references auth.users(id), provider text, provider_id text, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create table realtime.messages (topic text, extension text);
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable
    as $$ select current_setting('test.topic', true) $$;
  grant all on storage.objects, realtime.messages to anon, authenticated;
  create publication supabase_realtime;
`;

const SEED = `
  insert into auth.users values
    ('${DAN.auth}', false), ('${JESS.auth}', false), ('${STRANGER.auth}', false), ('${ANONYMOUS.auth}', true);
  insert into auth.identities values
    ('${DAN.auth}', 'discord', 'd-1', '{"full_name":"dan"}'),
    ('${JESS.auth}', 'discord', 'd-2', '{"full_name":"jess"}'),
    ('${STRANGER.auth}', 'discord', 'd-3', '{"full_name":"stranger"}');
  insert into public.players (id, browser_id, auth_id, display_name) values
    ('${DAN.player}', 'b-1', '${DAN.auth}', 'Dan'),
    ('${JESS.player}', 'b-2', '${JESS.auth}', 'Jess'),
    ('${ANONYMOUS.player}', 'b-4', '${ANONYMOUS.auth}', 'Old Row');
  insert into public.card_templates (id, creator_id, name, board_size) values ('${CARD}', '${DAN.player}', 'Card', 5);
  insert into public.rooms (id, host_id, join_code, template_id) values ('${ROOM}', '${DAN.player}', 'ABCDEF', '${CARD}');
  insert into public.games (id, room_id, round_number, seed) values ('${GAME}', '${ROOM}', 1, 's');
  insert into public.game_players (game_id, player_id) values ('${GAME}', '${DAN.player}');
  insert into public.game_nights (date) values ('2026-12-01');
  insert into public.tags (id, owner_id, name) values ('${TAG}', '${DAN.player}', 'Tag');
  insert into public.library_items (id, owner_id, text) values ('${ITEM}', '${DAN.player}', 'Item');
  insert into public.library_item_tags values ('${ITEM}', '${TAG}');
  insert into storage.objects values ('game-logos', '${DAN.player}/a.png');
  insert into realtime.messages values ('room:ABCDEF', 'broadcast');
`;

interface Caller {
  role: 'anon' | 'authenticated';
  uid?: string;
}
const signedOut: Caller = { role: 'anon' };
const as = (who: { auth: string }): Caller => ({ role: 'authenticated', uid: who.auth });

let db: PGlite;

/** Run one statement as an API caller, then undo it, so tests never affect each other. */
async function run(caller: Caller, sql: string, topic = 'room:ABCDEF') {
  await db.exec('begin');
  try {
    await db.exec(`
      set local test.uid = '${caller.uid ?? ''}';
      set local test.topic = '${topic}';
      set local role ${caller.role};`);
    const result = await db.query<Record<string, unknown>>(sql);
    return { rows: result.rows, changed: result.affectedRows ?? 0, code: null };
  } catch (err) {
    return { rows: [], changed: 0, code: (err as { code?: string }).code ?? 'unknown' };
  } finally {
    await db.exec('rollback');
  }
}

const TABLES: Record<string, { read: string; insert: string; update: string }> = {
  players: {
    read: 'select id from public.players',
    insert: `insert into public.players (browser_id, auth_id, display_name) values ('new', auth.uid(), 'New')`,
    update: `update public.players set display_name = 'x'`,
  },
  card_templates: {
    read: 'select * from public.card_templates',
    insert: `insert into public.card_templates (creator_id, name, board_size) values ('${DAN.player}', 'n', 5)`,
    update: `update public.card_templates set name = 'x'`,
  },
  rooms: {
    read: 'select * from public.rooms',
    insert: `insert into public.rooms (host_id, join_code) values ('${DAN.player}', 'NO-ROOM')`,
    update: `update public.rooms set status = 'finished'`,
  },
  games: {
    read: 'select * from public.games',
    insert: `insert into public.games (room_id, round_number, seed) values ('${ROOM}', 2, 's')`,
    update: `update public.games set calls_made = 9`,
  },
  game_players: {
    read: 'select * from public.game_players',
    insert: `insert into public.game_players (game_id, player_id) values ('${GAME}', '${JESS.player}')`,
    update: `update public.game_players set won = true`,
  },
  game_nights: {
    read: 'select * from public.game_nights',
    insert: `insert into public.game_nights (date) values ('2026-12-02')`,
    update: `update public.game_nights set name = 'x'`,
  },
  tags: {
    read: 'select * from public.tags',
    insert: `insert into public.tags (owner_id, name) values ('${DAN.player}', 'n')`,
    update: `update public.tags set name = 'x'`,
  },
  library_items: {
    read: 'select * from public.library_items',
    insert: `insert into public.library_items (owner_id, text) values ('${DAN.player}', 'n')`,
    update: `update public.library_items set text = 'x'`,
  },
  library_item_tags: {
    read: 'select * from public.library_item_tags',
    insert: `insert into public.library_item_tags values ('${ITEM}', '${TAG}') on conflict do nothing`,
    update: `update public.library_item_tags set tag_id = tag_id`,
  },
  'storage.objects': {
    read: 'select * from storage.objects',
    insert: `insert into storage.objects values ('game-logos', '${DAN.player}/b.png')`,
    update: `update storage.objects set name = name`,
  },
  'realtime.messages': {
    read: 'select * from realtime.messages',
    insert: `insert into realtime.messages values ('room:ABCDEF', 'broadcast')`,
    update: `update realtime.messages set topic = topic`,
  },
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STAND_INS);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (file === FRIENDS_ONLY) await db.exec(SEED);
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
}, 60_000);

describe('friends only', () => {
  const outsiders: [string, Caller][] = [
    ['signed out', signedOut],
    ['an unapproved Discord login', as(STRANGER)],
    ['an anonymous session', as(ANONYMOUS)],
  ];

  for (const [who, caller] of outsiders) {
    for (const [table, sql] of Object.entries(TABLES)) {
      it(`${who} gets nothing from ${table}`, async () => {
        const read = await run(caller, sql.read);
        expect(read.rows).toEqual([]);
        // Empty, never an error: the keepalive ping and the live check need a 200.
        expect(read.code).toBeNull();
        expect((await run(caller, sql.insert)).code).toBe('42501');
        expect((await run(caller, sql.update)).changed).toBe(0);
        if (table !== 'realtime.messages') {
          const name = table.includes('.') ? table : `public.${table}`;
          expect((await run(caller, `delete from ${name}`)).changed).toBe(0);
        }
      });
    }
  }

  it('locks every table in the public schema', async () => {
    const { rows } = await db.query<{ name: string }>(`
      select c.relname as name from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and c.relname <> 'friends'
         and not (c.relrowsecurity and exists (
           select 1 from pg_policy p
            where p.polrelid = c.oid and p.polname = 'friends only' and not p.polpermissive))`);
    expect(rows).toEqual([]);
  });

  it('an approved friend can still play', async () => {
    for (const [table, sql] of Object.entries(TABLES)) {
      const read = await run(as(DAN), sql.read);
      expect(read.rows.length, `read ${table}`).toBeGreaterThan(0);
      // Dan already has a player; one per login is its own rule (23505).
      const insert = await run(as(DAN), sql.insert);
      expect(insert.code, `insert ${table}`).toBe(table === 'players' ? '23505' : null);
    }
    // Host swaps and take-backs write other players' rows.
    expect((await run(as(JESS), TABLES.game_players.update)).changed).toBe(1);
    expect((await run(as(JESS), TABLES.games.update)).changed).toBe(1);
    expect((await run(as(JESS), TABLES.rooms.update)).changed).toBe(1);
  });
});

describe('the list', () => {
  it('approves players linked to Discord and nobody else', async () => {
    const { rows } = await db.query('select auth_id from public.friends where approved order by 1');
    expect(rows).toEqual([{ auth_id: DAN.auth }, { auth_id: JESS.auth }]);
  });

  it('cannot be read or written through the API, even by a friend', async () => {
    for (const caller of [signedOut, as(STRANGER), as(DAN)]) {
      expect((await run(caller, 'select * from public.friends')).code).toBe('42501');
      expect((await run(caller, 'update public.friends set approved = true')).code).toBe('42501');
      expect(
        (await run(caller, `insert into public.friends (auth_id, approved) values ('${STRANGER.auth}', true)`)).code,
      ).toBe('42501');
    }
  });

  it('puts a new login on the list unapproved, once, and lets them in when ticked', async () => {
    const ask = async () => {
      await db.exec(`set test.uid = '${STRANGER.auth}'; set role authenticated;`);
      const { rows } = await db.query<{ ok: boolean }>('select public.request_access() as ok');
      await db.exec('reset role; reset test.uid;');
      return rows[0].ok;
    };
    expect(await ask()).toBe(false);
    expect(await ask()).toBe(false);
    const { rows } = await db.query(
      `select discord_name, discord_id, approved from public.friends where auth_id = '${STRANGER.auth}'`,
    );
    expect(rows).toEqual([{ discord_name: 'stranger', discord_id: 'd-3', approved: false }]);

    await db.exec(`update public.friends set approved = true where auth_id = '${STRANGER.auth}'`);
    expect(await ask()).toBe(true);
    expect((await run(as(STRANGER), TABLES.players.insert)).code).toBeNull();
    await db.exec(`delete from public.friends where auth_id = '${STRANGER.auth}'`);
  });

  it('never lists an anonymous session or a signed-out caller', async () => {
    expect((await run(as(ANONYMOUS), 'select public.request_access() as ok')).rows).toEqual([{ ok: false }]);
    expect((await run(signedOut, 'select public.request_access()')).code).toBe('42501');
  });
});

describe('players', () => {
  it('lets a friend edit their own name and nobody else’s', async () => {
    expect((await run(as(DAN), TABLES.players.update)).changed).toBe(1);
    expect(
      (await run(as(DAN), `update public.players set display_name = 'x' where id = '${JESS.player}'`)).changed,
    ).toBe(0);
  });

  it('never lets auth_id, browser_id or claim_code be changed', async () => {
    for (const column of ['auth_id = auth.uid()', `browser_id = 'x'`, `claim_code = 'x'`]) {
      expect((await run(as(DAN), `update public.players set ${column}`)).code).toBe('42501');
    }
  });

  it('refuses a new player under another login', async () => {
    const sql = `insert into public.players (browser_id, auth_id, display_name) values ('n', '${STRANGER.auth}', 'n')`;
    expect((await run(as(DAN), sql)).code).toBe('42501');
  });

  it('hands a whole row only to a friend', async () => {
    const sql = `select * from public.get_my_player('b-1')`;
    expect((await run(as(STRANGER), sql)).rows).toEqual([]);
    expect((await run(as(ANONYMOUS), sql)).rows).toEqual([]);
    expect((await run(as(ANONYMOUS), 'select * from public.get_login_player()')).rows).toEqual([]);
    expect((await run(as(DAN), 'select * from public.get_login_player()')).rows).toHaveLength(1);
  });

  it('has no way left to claim a player', async () => {
    expect((await run(as(DAN), `select public.link_player('${JESS.player}')`)).code).toBe('42883');
    expect((await run(as(DAN), `select public.claim_player('x')`)).code).toBe('42883');
    expect((await run(signedOut, `select public.get_my_player('b-1')`)).code).toBe('42501');
  });
});

describe('rooms', () => {
  it('tells a signed-out visitor only whether a code exists', async () => {
    const exists = async (code: string) =>
      (await run(signedOut, `select public.room_exists('${code}') as ok`)).rows[0].ok;
    expect(await exists('ABCDEF')).toBe(true);
    expect(await exists('NO-ROOM')).toBe(false);
  });

  it('gives friends only the room channels', async () => {
    expect((await run(as(DAN), TABLES['realtime.messages'].insert, 'other')).code).toBe('42501');
  });
});

describe('applying the file', () => {
  const sql = readFileSync(join(MIGRATIONS, FRIENDS_ONLY), 'utf8');

  it('is safe to run twice, and never re-approves someone unticked', async () => {
    await db.exec(`update public.friends set approved = false where auth_id = '${JESS.auth}'`);
    await db.exec(sql);
    const { rows } = await db.query(`select approved from public.friends where auth_id = '${JESS.auth}'`);
    expect(rows).toEqual([{ approved: false }]);
    await db.exec(`update public.friends set approved = true where auth_id = '${JESS.auth}'`);
  });
});
