-- =============================================================================
-- Honest win places: the database hands out first and second (#95).
--
--   * Each tab used to work out its own place from the winners it had heard of,
--     so two bingos within the broadcast delay both saved finish_position 1.
--     claim_win() locks the round and gives the next free place.
--   * The round's status and pattern are worked out from the saved wins every
--     time, so a win and a take-back landing together can no longer leave a
--     round with a winner marked 'active' and off the leaderboard.
--   * game_players.win_pattern keeps each winner's own pattern. Null on rows
--     saved before this.
--   * Each claim carries an id, and taking it back records that id. A request the
--     app gave up on can still arrive late; the id stops it undoing what came
--     after it.
--
-- First to reach the database is first; PC clocks can disagree. What counts as
-- a win is still decided in the winner's tab (0002).
--
-- Both functions run as the caller, so the friends-only rules (0009) apply.
--
-- HOW TO APPLY: paste the whole file into the Supabase SQL Editor and run it
-- right before merging. It is one transaction, it is safe to run twice, and it
-- only adds things, so the build before it keeps working.
-- =============================================================================

begin;

alter table public.game_players add column if not exists win_pattern text;
alter table public.game_players add column if not exists taken_back_claim uuid;

-- Number the round's winners 1, 2, 3 with no gaps or ties, and make the round
-- match them. Callers hold the round's lock.
create or replace function public.settle_round(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pattern text;
begin
  update public.game_players gp
     set finish_position = placed.place
    from (
      select id, row_number() over (order by finish_position nulls last, id) as place
        from public.game_players
       where game_id = p_game_id and won
    ) placed
   where gp.id = placed.id
     and gp.finish_position is distinct from placed.place;

  select win_pattern into v_pattern
    from public.game_players
   where game_id = p_game_id and won and finish_position = 1;

  if found then
    -- A round the host already closed as 'cancelled' was won after all.
    update public.games
       set status = 'won',
           win_pattern = coalesce(v_pattern, win_pattern),
           ended_at = case when status = 'won' then coalesce(ended_at, now()) else now() end
     where id = p_game_id;
  else
    -- Only a won round reopens; a cancelled one stays closed.
    update public.games
       set status = 'active', win_pattern = null, ended_at = null
     where id = p_game_id and status = 'won';
  end if;
end;
$$;

-- Save a win and return its place. Asking again returns the place already
-- given. Null when the player has no row in this round yet, or when this very
-- claim was already taken back.
create or replace function public.claim_win(
  p_game_id uuid, p_player_id uuid, p_pattern text, p_marks jsonb, p_bingo_time_ms int, p_claim uuid)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_place int;
begin
  -- One claim or take-back per round at a time. "No key" so that a friend
  -- joining the round is not held up.
  perform 1 from public.games where id = p_game_id for no key update;

  update public.game_players gp
     set won = true,
         marks = p_marks,
         win_pattern = case when gp.won then coalesce(gp.win_pattern, p_pattern) else p_pattern end,
         bingo_time_ms = case when gp.won then coalesce(gp.bingo_time_ms, p_bingo_time_ms) else p_bingo_time_ms end,
         finish_position = case when gp.won and gp.finish_position is not null then gp.finish_position else (
           select coalesce(max(w.finish_position), 0) + 1
             from public.game_players w
            where w.game_id = p_game_id and w.won and w.id <> gp.id
         ) end
   where gp.game_id = p_game_id and gp.player_id = p_player_id
     and gp.taken_back_claim is distinct from p_claim;
  if not found then
    return null;
  end if;

  perform public.settle_round(p_game_id);
  select finish_position into v_place
    from public.game_players
   where game_id = p_game_id and player_id = p_player_id;
  return v_place;
end;
$$;

-- Take a win back: later winners move up a place, and the round reopens only if
-- nobody holds a win. Null marks leave the saved ones alone. p_claim is the claim
-- being taken back, null when this tab did not make it (the win came back with a
-- refresh). Taking the same claim back twice does nothing, so a late copy cannot
-- erase a win made since.
create or replace function public.retract_win(
  p_game_id uuid, p_player_id uuid, p_marks jsonb default null, p_claim uuid default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.games where id = p_game_id for no key update;

  update public.game_players
     set won = false,
         finish_position = null,
         bingo_time_ms = null,
         win_pattern = null,
         marks = coalesce(p_marks, marks),
         taken_back_claim = coalesce(p_claim, taken_back_claim)
   where game_id = p_game_id and player_id = p_player_id
     and (p_claim is null or taken_back_claim is distinct from p_claim);

  perform public.settle_round(p_game_id);
end;
$$;

revoke all on function public.settle_round(uuid) from public, anon, authenticated;
revoke all on function public.claim_win(uuid, uuid, text, jsonb, int, uuid) from public, anon, authenticated;
revoke all on function public.retract_win(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
-- settle_round too: the other two run as the caller and call it.
grant execute on function public.settle_round(uuid) to authenticated;
grant execute on function public.claim_win(uuid, uuid, text, jsonb, int, uuid) to authenticated;
grant execute on function public.retract_win(uuid, uuid, jsonb, uuid) to authenticated;

commit;

-- The API keeps its own copy of the schema; this makes it look again.
notify pgrst, 'reload schema';
