-- =============================================================================
-- Host takeover: a friend can run the night when the host drops out (#98).
--
--   * rooms.acting_host_id names the friend standing in. Null means the
--     original host runs the room. host_id never changes, so the card, the
--     history and the host's own setup stay theirs.
--   * take_host() is the only thing the app uses to change it. Two friends who
--     click at once end with one host: the room row is locked, and a click only
--     counts if the host is still the one that friend was looking at.
--
-- The database cannot tell whether the host has really gone; the app waits a
-- minute before offering the button, and friends trust each other (0009).
--
-- HOW TO APPLY: paste the whole file into the Supabase SQL Editor and run it
-- right before merging. It is one transaction, it is safe to run twice, and it
-- only adds things, so the build before it keeps working.
-- =============================================================================

begin;

alter table public.rooms
  add column if not exists acting_host_id uuid
    constraint rooms_acting_host_id_fkey references public.players(id) on delete set null;

-- Returns whoever hosts the room afterwards: the caller if they got it, or the
-- friend who got there first. Null when the room is gone.
--
-- SECURITY DEFINER because players.auth_id is not readable through the API. It
-- therefore skips the table locks and has to ask is_friend() itself.
create or replace function public.take_host(p_room_id uuid, p_expected_host uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid;
  v_host   uuid;
  v_holder uuid;
begin
  if not public.is_friend() then
    raise exception 'Friends only' using errcode = '42501';
  end if;

  select p.id into v_me
    from public.players p
   where p.auth_id = auth.uid()
   order by p.created_at
   limit 1;
  if v_me is null then
    raise exception 'No player for this login' using errcode = '42501';
  end if;

  select r.host_id, coalesce(r.acting_host_id, r.host_id)
    into v_host, v_holder
    from public.rooms r
   where r.id = p_room_id
     for update;

  -- Already changed hands, or a retry of a click that worked: say who has it.
  if v_holder is distinct from p_expected_host or v_holder = v_me then
    return v_holder;
  end if;

  update public.rooms
     set acting_host_id = case when v_me = v_host then null else v_me end
   where id = p_room_id;
  return v_me;
end;
$$;
revoke all on function public.take_host(uuid, uuid) from public, anon, authenticated;
grant execute on function public.take_host(uuid, uuid) to authenticated;

commit;

-- The API keeps its own copy of the schema; this makes it look again.
notify pgrst, 'reload schema';
