-- Games-only security hardening for Passogram.
-- Existing RPC signatures and all non-Games systems remain unchanged.

create table if not exists private.passogram_game_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (user_id, action)
);
alter table private.passogram_game_rate_limits enable row level security;
revoke all on private.passogram_game_rate_limits from public, anon, authenticated;

create or replace function private.passogram_game_enforce_rate_limit(
  p_action text,
  p_limit integer,
  p_window interval
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_started timestamptz;
  v_count integer;
begin
  if v_user is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered Passogram account is required.' using errcode = '42501';
  end if;
  if p_action is null or p_limit < 1 or p_window <= interval '0 seconds' then
    raise exception 'Invalid game request limit.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('passogram-game-rate:' || v_user::text || ':' || p_action, 0)
  );

  select window_started_at, request_count
    into v_started, v_count
    from private.passogram_game_rate_limits
   where user_id = v_user and action = p_action
   for update;

  if not found or v_started <= now() - p_window then
    insert into private.passogram_game_rate_limits(user_id, action, window_started_at, request_count)
    values (v_user, p_action, now(), 1)
    on conflict (user_id, action) do update
      set window_started_at = excluded.window_started_at, request_count = 1;
    return;
  end if;

  if v_count >= p_limit then
    raise exception 'You are doing that too often. Please wait before trying again.'
      using errcode = 'P0001';
  end if;

  update private.passogram_game_rate_limits
     set request_count = request_count + 1
   where user_id = v_user and action = p_action;
end;
$$;

-- Challenge limits are checked before processing the supplied opponent array.
create or replace function public.passogram_game_challenge(p_game text, p_opponents uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  v_catalog public.passogram_game_catalog%rowtype;
  v_opponents uuid[]; v_id uuid; v_opponent uuid;
begin
  perform private.passogram_game_enforce_rate_limit('challenge', 8, interval '1 hour');
  if coalesce(cardinality(p_opponents), 0) > 3 then
    raise exception 'Choose no more than three opponents for a game.';
  end if;

  select * into v_catalog from public.passogram_game_catalog where id = p_game and active;
  if not found then raise exception 'This game is not available.'; end if;

  select coalesce(array_agg(distinct x), '{}') into v_opponents
    from unnest(coalesce(p_opponents, '{}'::uuid[])) x where x is not null and x <> v_me;
  if cardinality(v_opponents) + 1 not between v_catalog.min_players and v_catalog.max_players then
    raise exception 'Choose the right number of opponents for this game.';
  end if;
  if (select count(*) from public.profiles where id = any(v_opponents)) <> cardinality(v_opponents) then
    raise exception 'That member could not be found.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('passogram-game:' || v_me::text, 0));
  if (select count(*) from public.passogram_game_matches where host_id = v_me and status = 'pending') >= 10 then
    raise exception 'You have too many challenges waiting. Cancel one first.';
  end if;
  if exists (select 1 from public.passogram_game_matches
             where host_id = v_me and status = 'pending' and game_id = p_game
               and players @> v_opponents and cardinality(players) = cardinality(v_opponents) + 1) then
    raise exception 'You already have this challenge waiting.';
  end if;

  insert into public.passogram_game_matches (game_id, host_id, players, accepted)
  values (p_game, v_me, array[v_me] || v_opponents, array[v_me])
  returning id into v_id;

  -- The existing direct_messages trigger enforces recipient message-request preferences.
  foreach v_opponent in array v_opponents loop
    insert into public.direct_messages (sender_id, recipient_id, body)
    values (v_me, v_opponent, '[[PASSOGRAM_GAME_INVITE]]' || jsonb_build_object('matchId', v_id, 'gameId', p_game)::text);
  end loop;
  return v_id;
end $$;

create or replace function public.passogram_game_respond(p_match uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
  v_min int;
begin
  perform private.passogram_game_enforce_rate_limit('respond', 30, interval '1 minute');
  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) then raise exception 'Game not found.'; end if;
  if m.status <> 'pending' or v_me = any(m.accepted) then raise exception 'This invitation is no longer waiting for you.'; end if;

  if p_accept then
    m.accepted := m.accepted || v_me;
  else
    select min_players into v_min from public.passogram_game_catalog where id = m.game_id;
    if cardinality(m.players) - 1 < v_min then
      update public.passogram_game_matches set status = 'declined', updated_at = now(), version = version + 1 where id = p_match;
      return;
    end if;
    m.players := array_remove(m.players, v_me);
  end if;

  if cardinality(m.accepted) = cardinality(m.players) then
    m.status := 'active';
    m.state := private.passogram_game_initial_state(m.game_id);
    m.turn_started_at := now();
  end if;

  update public.passogram_game_matches set
    players = m.players, accepted = m.accepted, status = m.status, state = m.state,
    turn_started_at = m.turn_started_at, updated_at = now(), version = version + 1
  where id = p_match;
end $$;

create or replace function public.passogram_game_cancel(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.passogram_game_require_user();
begin
  perform private.passogram_game_enforce_rate_limit('cancel', 20, interval '1 minute');
  update public.passogram_game_matches set status = 'cancelled', updated_at = now(), version = version + 1
  where id = p_match and host_id = v_me and status = 'pending';
  if not found then raise exception 'Only the challenger can cancel a waiting challenge.'; end if;
end $$;

create or replace function public.passogram_game_move(p_match uuid, p_move jsonb, p_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
  v_seat int; v_out int[]; v_result jsonb; v_winners uuid[]; v_done boolean;
begin
  perform private.passogram_game_enforce_rate_limit('move', 60, interval '1 minute');
  if p_move is null or jsonb_typeof(p_move) <> 'object' or pg_column_size(p_move) > 2048
     or p_version is null or p_version < 0 then
    raise exception 'Invalid game move.' using errcode = '22023';
  end if;

  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) then raise exception 'Game not found.'; end if;
  if m.status <> 'active' then raise exception 'This game is not in play.'; end if;
  if m.version <> p_version then raise exception 'The board has changed. Please try again.'; end if;
  v_seat := array_position(m.players, v_me) - 1;
  if v_seat <> m.turn then raise exception 'It is not your turn.'; end if;

  select coalesce(array_agg(x::int), '{}') into v_out from jsonb_array_elements_text(coalesce(m.state->'out', '[]')) x;
  v_result := private.passogram_game_apply(m.game_id, m.state, v_seat, cardinality(m.players), p_move, v_out);
  v_done := (v_result->>'finished')::boolean;
  select coalesce(array_agg(m.players[x::int + 1]), '{}') into v_winners
    from jsonb_array_elements_text(v_result->'winners') x;

  update public.passogram_game_matches set
    state = (v_result->'state') || jsonb_build_object('out', to_jsonb(v_out)),
    turn = (v_result->>'turn')::int,
    status = case when v_done then 'finished' else 'active' end,
    winners = v_winners,
    is_draw = v_done and cardinality(v_winners) = 0,
    end_reason = case when v_done then 'played' end,
    finished_at = case when v_done then now() end,
    turn_started_at = now(), updated_at = now(), version = version + 1
  where id = p_match;
  if v_done then perform private.passogram_game_record_result(p_match); end if;
end $$;

create or replace function public.passogram_game_resign(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
begin
  perform private.passogram_game_enforce_rate_limit('resign', 10, interval '1 minute');
  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) or m.status <> 'active' then raise exception 'This game is not in play.'; end if;
  perform private.passogram_game_forfeit(p_match, array_position(m.players, v_me) - 1, 'resigned');
end $$;

create or replace function public.passogram_game_claim_timeout(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
begin
  perform private.passogram_game_enforce_rate_limit('timeout', 10, interval '1 minute');
  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) or m.status <> 'active' then raise exception 'This game is not in play.'; end if;
  if m.players[m.turn + 1] = v_me
     or (array_position(m.players, v_me) - 1) in (select x::int from jsonb_array_elements_text(coalesce(m.state->'out', '[]')) x)
     or m.turn_started_at > now() - interval '72 hours' then
    raise exception 'A turn can be claimed after 72 hours without a move.';
  end if;
  perform private.passogram_game_forfeit(p_match, m.turn, 'timeout');
end $$;

-- Repeated pairings have lower Elo impact; a single match is capped at 16 points.
create or replace function private.passogram_game_rating_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.passogram_game_matches%rowtype;
  v_repeat_pairing boolean := false;
  v_opponent uuid;
  v_change integer;
begin
  if new.played <= old.played or new.rating = old.rating then
    return new;
  end if;

  select *
    into v_match
    from public.passogram_game_matches m
   where m.game_id = new.game_id
     and m.status = 'finished'
     and m.finished_at = transaction_timestamp()
     and new.user_id = any(m.players)
   order by m.id
   limit 1;

  if not found then
    new.rating := old.rating;
    return new;
  end if;

  foreach v_opponent in array v_match.players loop
    continue when v_opponent = new.user_id;
    if (
      select count(*)
        from public.passogram_game_matches prior
       where prior.id <> v_match.id
         and prior.game_id = new.game_id
         and prior.status = 'finished'
         and prior.finished_at >= now() - interval '24 hours'
         and prior.players @> array[new.user_id, v_opponent]::uuid[]
    ) >= 2 then
      v_repeat_pairing := true;
      exit;
    end if;
  end loop;

  v_change := new.rating - old.rating;
  if v_repeat_pairing then v_change := round(v_change * 0.25)::integer; end if;
  v_change := greatest(-16, least(16, v_change));
  new.rating := greatest(100, old.rating + v_change);
  return new;
end;
$$;

drop trigger if exists passogram_game_rating_guard on public.passogram_game_stats;
create trigger passogram_game_rating_guard
before update on public.passogram_game_stats
for each row execute function private.passogram_game_rating_guard();

revoke all on function private.passogram_game_enforce_rate_limit(text, integer, interval),
  private.passogram_game_rating_guard()
from public, anon, authenticated;

-- The repository has no canonical account-blocking table or function yet.
-- Invitations still pass through the existing direct_messages request-preference trigger.
-- Do not create a parallel block system here; wire this check to the canonical feature
-- when that feature is present.
