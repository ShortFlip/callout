-- =============================================================================
-- Friends only: nobody outside an approved list can read or write anything.
--
-- Until now the Discord wall lived only in the browser, and the tables trusted
-- anyone holding the public key. This moves the wall into the database.
--
--   * public.friends lists Discord logins. `approved` is ticked by hand in the
--     Supabase Table Editor; no API role can read or write the table.
--   * Every table gets one RESTRICTIVE "friends only" policy. Restrictive
--     policies are ANDed with whatever else exists, so this holds even if the
--     live policies have drifted from these files, and a permissive policy
--     added later cannot open a table again. Friends still trust each other
--     (decision 0002): nothing here stops one friend editing another's round.
--   * players: you may only create and edit your own row, and auth_id can no
--     longer be changed through the API.
--   * Claiming a player (link_player, claim_player) is gone.
--   * Realtime: only friends may join or send on a private room channel.
--
-- HOW TO APPLY: paste the whole file into the Supabase SQL Editor and run it
-- right before merging. It is one transaction: any failure changes nothing. It
-- is safe to run twice. Then turn OFF Realtime Settings > "Allow public
-- access"; without that, public channels skip the realtime policies below.
--
-- The previous build keeps working for signed-in friends, except that its
-- public channels are refused once that setting is off.
-- =============================================================================

begin;

-- ── 1. The list ─────────────────────────────────────────────────────────────

create table if not exists public.friends (
  auth_id      uuid primary key references auth.users(id) on delete cascade,
  discord_name text,
  discord_id   text,
  approved     boolean not null default false,
  requested_at timestamptz not null default now()
);

-- RLS on with no policy, and no grants: only the dashboard and the definer
-- functions below ever touch it, so nobody can approve themselves.
alter table public.friends enable row level security;
revoke all on public.friends from public, anon, authenticated;

-- Everyone already playing through a Discord login stays in.
insert into public.friends (auth_id, discord_name, discord_id, approved)
select distinct on (p.auth_id)
  p.auth_id, p.display_name, i.provider_id, true
from public.players p
join auth.users u on u.id = p.auth_id and not u.is_anonymous
join auth.identities i on i.user_id = u.id and i.provider = 'discord'
on conflict (auth_id) do nothing;

do $$
begin
  if not exists (select 1 from public.friends where approved) then
    raise exception 'No player is linked to Discord, so this would lock everyone out. Nothing was changed.';
  end if;
end;
$$;

-- ── 2. Questions the app and the policies may ask ───────────────────────────

-- Supabase grants EXECUTE on new functions to anon and authenticated by
-- default, so each one names its callers explicitly.

-- anon may call it because the policies run as the caller: without the grant a
-- signed-out read would be an error instead of an empty answer, and the
-- keepalive ping and the live check both rely on the empty answer.
create or replace function public.is_friend()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friends f
     where f.auth_id = auth.uid() and f.approved
  );
$$;
revoke all on function public.is_friend() from public, anon, authenticated;
grant execute on function public.is_friend() to anon, authenticated;

-- Called on every sign-in. True: come in. False: you are on the list, waiting.
-- The name comes from auth.identities, which Discord fills, not from
-- user_metadata, which the user can rewrite to look like somebody else.
create or replace function public.request_access()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.friends (auth_id, discord_name, discord_id)
  select i.user_id,
         left(coalesce(i.identity_data ->> 'full_name', i.identity_data ->> 'name'), 80),
         i.provider_id
    from auth.identities i
   where i.user_id = auth.uid() and i.provider = 'discord'
   limit 1
  on conflict (auth_id) do nothing;

  return public.is_friend();
end;
$$;
revoke all on function public.request_access() from public, anon, authenticated;
grant execute on function public.request_access() to authenticated;

-- A shared link opened while signed out must show the sign-in screen for a real
-- room and a 404 for a made-up one. This says only whether the code exists.
create or replace function public.room_exists(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.rooms r where r.join_code = p_code);
$$;
revoke all on function public.room_exists(text) from public, anon, authenticated;
grant execute on function public.room_exists(text) to anon, authenticated;

-- ── 3. One lock on every table ──────────────────────────────────────────────

-- From the catalog rather than a list, so a table that exists only on the live
-- database is locked too. (select ...) makes Postgres ask once per query, not
-- once per row.
do $$
declare
  t record;
begin
  for t in
    select c.oid::regclass as name
      from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p')
       and c.oid <> 'public.friends'::regclass
  loop
    execute format('alter table %s enable row level security', t.name);
    execute format('drop policy if exists "friends only" on %s', t.name);
    execute format(
      'create policy "friends only" on %s as restrictive for all to public '
      'using ((select public.is_friend())) with check ((select public.is_friend()))',
      t.name);
  end loop;

  -- A view reads as its owner and would walk straight past the locks above.
  if exists (
    select 1 from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
  ) then
    raise exception 'The public schema has a view, which these rules do not cover. Nothing was changed.';
  end if;
end;
$$;

-- Image files. Opening a public image by its URL never consults these policies,
-- so pictures still load; listing, uploading, replacing and deleting do.
drop policy if exists "friends only" on storage.objects;
create policy "friends only"
  on storage.objects as restrictive for all to public
  using ((select public.is_friend()))
  with check ((select public.is_friend()));

-- ── 4. Your own player only ─────────────────────────────────────────────────

drop policy if exists "players: create only your own" on public.players;
create policy "players: create only your own"
  on public.players as restrictive for insert to public
  with check (auth_id = (select auth.uid()));

drop policy if exists "players: edit only your own" on public.players;
create policy "players: edit only your own"
  on public.players as restrictive for update to public
  using (auth_id = (select auth.uid()))
  with check (auth_id = (select auth.uid()));

revoke insert, update on public.players from anon, authenticated;
grant insert (browser_id, auth_id, display_name) on public.players to authenticated;
grant update (display_name, avatar_url) on public.players to authenticated;

-- ── 5. No more claiming ─────────────────────────────────────────────────────

drop function if exists public.link_player(uuid);
drop function if exists public.claim_player(text);

-- These two skip the table locks (security definer), so they ask for themselves.
create or replace function public.get_my_player(p_browser_id text)
returns setof public.players
language sql
stable
security definer
set search_path = public
as $$
  select * from public.players
   where browser_id = p_browser_id and public.is_friend()
   limit 1;
$$;

create or replace function public.get_login_player()
returns setof public.players
language sql
stable
security definer
set search_path = public
as $$
  select * from public.players
   where auth_id = auth.uid() and public.is_friend()
   order by created_at
   limit 1;
$$;

revoke all on function public.get_my_player(text) from public, anon, authenticated;
grant execute on function public.get_my_player(text) to authenticated;
revoke all on function public.get_login_player() from public, anon, authenticated;
grant execute on function public.get_login_player() to authenticated;

-- ── 6. Room messages ────────────────────────────────────────────────────────

-- RLS is already on for realtime.messages, and trying to enable it again fails
-- with "must be owner of table messages".
drop policy if exists "friends join rooms" on realtime.messages;
create policy "friends join rooms"
  on realtime.messages for select to authenticated
  using (
    (select public.is_friend())
    and extension in ('broadcast', 'presence')
    and (select realtime.topic()) like 'room:%'
  );

drop policy if exists "friends send to rooms" on realtime.messages;
create policy "friends send to rooms"
  on realtime.messages for insert to authenticated
  with check (
    (select public.is_friend())
    and extension in ('broadcast', 'presence')
    and (select realtime.topic()) like 'room:%'
  );

commit;

-- Who got in. Anyone here you do not know: untick `approved` in Table Editor.
select discord_name, discord_id, approved from public.friends order by 1;
