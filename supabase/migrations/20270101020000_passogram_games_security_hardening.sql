-- Games-only security hardening for Passogram.
-- Keeps existing RPC signatures, chat triggers, RLS policies and all non-Games features unchanged.

create table if not exists private.passogram_game_rate_limits (
  user_id uuid not null,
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

create or replace function private.passogram_game_match_rate_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Challenge creation is the most abuse-prone entry point.
    perform private.passogram_game_enforce_rate_limit('challenge', 8, interval '1 hour');
  else
    -- Covers respond, cancel, move, resign and timeout RPC writes.
    perform private.passogram_game_enforce_rate_limit('match_write', 60, interval '1 minute');
  end if;
  return new;
end;
$$;

drop trigger if exists passogram_game_match_rate_guard on public.passogram_game_matches;
create trigger passogram_game_match_rate_guard
before insert or update on public.passogram_game_matches
for each row execute function private.passogram_game_match_rate_guard();

-- Reduce the impact of repeated rating exchanges between the same accounts.
-- The first two games in a 24-hour player pairing retain normal Elo impact.
-- From the third repeated pairing onward, rating movement is quarter-weighted,
-- and no single match can move a rating by more than 16 points.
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
    -- A stats update not tied to the current match must not gain a rating change.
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
  if v_repeat_pairing then
    v_change := round(v_change * 0.25)::integer;
  end if;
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
  private.passogram_game_match_rate_guard(),
  private.passogram_game_rating_guard()
from public, anon, authenticated;

-- No block-list table or block relation exists in the current repository schema.
-- Game invitations continue to pass through the existing direct_messages preference
-- trigger. A block check must be added when the canonical blocking system exists;
-- this migration deliberately does not invent or alter a parallel block system.
