-- Passogram Games: server-authoritative turn-based multiplayer.
-- Clients can only read. Every change goes through a SECURITY DEFINER function,
-- so turns, rules, scores, ratings and achievements cannot be forged.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Catalog. A new game needs a row here, a branch in private.passogram_game_initial_state
-- and private.passogram_game_apply, and a board component in src/games/boards.tsx.
create table if not exists public.passogram_game_catalog (
  id text primary key,
  min_players smallint not null default 2 check (min_players >= 2),
  max_players smallint not null default 2 check (max_players >= min_players),
  active boolean not null default true
);
insert into public.passogram_game_catalog (id, min_players, max_players) values
  ('tic-tac-toe', 2, 2), ('connect-four', 2, 2), ('reversi', 2, 2), ('dots-and-boxes', 2, 4)
on conflict (id) do nothing;

create table if not exists public.passogram_game_matches (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.passogram_game_catalog(id),
  host_id uuid not null,
  players uuid[] not null check (cardinality(players) between 2 and 4),
  accepted uuid[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','active','finished','declined','cancelled')),
  state jsonb not null default '{}'::jsonb,
  turn smallint not null default 0,
  winners uuid[] not null default '{}',
  is_draw boolean not null default false,
  end_reason text check (end_reason in ('played','resigned','timeout')),
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  turn_started_at timestamptz,
  finished_at timestamptz
);
create index if not exists passogram_game_matches_players_idx on public.passogram_game_matches using gin (players);
create index if not exists passogram_game_matches_host_pending_idx on public.passogram_game_matches (host_id) where status = 'pending';

create table if not exists public.passogram_game_stats (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null references public.passogram_game_catalog(id),
  played integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  rating integer not null default 1000,
  streak integer not null default 0,
  best_streak integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
create index if not exists passogram_game_stats_ranking_idx on public.passogram_game_stats (game_id, rating desc, wins desc);

create table if not exists public.passogram_game_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  earned_at timestamptz not null default now(),
  primary key (user_id, code)
);

create or replace function private.passogram_game_initial_state(p_game text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v_board int[];
begin
  if p_game = 'tic-tac-toe' then
    return jsonb_build_object('board', to_jsonb(array_fill(0, array[9])));
  elsif p_game = 'connect-four' then
    return jsonb_build_object('board', to_jsonb(array_fill(0, array[42])));
  elsif p_game = 'reversi' then
    v_board := array_fill(0, array[64]);
    -- 1-based positions: seat 0 (value 1) moves first.
    v_board[28] := 2; v_board[29] := 1; v_board[36] := 1; v_board[37] := 2;
    return jsonb_build_object('board', to_jsonb(v_board));
  elsif p_game = 'dots-and-boxes' then
    return jsonb_build_object(
      'h', to_jsonb(array_fill(0, array[20])),
      'v', to_jsonb(array_fill(0, array[20])),
      'boxes', to_jsonb(array_fill(0, array[16])));
  end if;
  raise exception 'This game is not available.';
end $$;

-- Cells a Reversi disc at p_cell (0-based) would flip.
create or replace function private.passogram_reversi_flips(p_board int[], p_cell int, p_value int)
returns int[] language plpgsql immutable set search_path = '' as $$
declare
  v_flips int[] := '{}'; v_line int[]; dr int; dc int; r int; c int;
begin
  if p_board[p_cell + 1] <> 0 then return v_flips; end if;
  for dr in -1..1 loop
    for dc in -1..1 loop
      continue when dr = 0 and dc = 0;
      v_line := '{}';
      r := p_cell / 8 + dr; c := p_cell % 8 + dc;
      while r between 0 and 7 and c between 0 and 7 loop
        if p_board[r * 8 + c + 1] = 0 then exit; end if;
        if p_board[r * 8 + c + 1] = p_value then v_flips := v_flips || v_line; exit; end if;
        v_line := v_line || (r * 8 + c);
        r := r + dr; c := c + dc;
      end loop;
    end loop;
  end loop;
  return v_flips;
end $$;

-- Applies one move. Returns {state, turn, finished, winners:[seat,...]}.
-- p_out lists seats that have resigned and no longer take turns.
create or replace function private.passogram_game_apply(
  p_game text, p_state jsonb, p_seat int, p_count int, p_move jsonb, p_out int[]
) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  b int[]; h int[]; v int[]; boxes int[];
  i int; r int; c int; k int; n int; dr int; dc int;
  v_value int := p_seat + 1;
  v_next int := p_seat;
  v_done boolean := false;
  v_winners int[] := '{}';
  v_flips int[];
  v_won boolean := false;
  v_gained int := 0;
  v_best int := -1;
  v_edge text;
  v_state jsonb;

begin
  -- Next seat that is still playing.
  for k in 1..p_count loop
    v_next := (p_seat + k) % p_count;
    exit when not (v_next = any(p_out));
  end loop;

  if p_game in ('tic-tac-toe', 'connect-four', 'reversi') then
    select array_agg(x::int order by o) into b
      from jsonb_array_elements_text(p_state->'board') with ordinality t(x, o);
  end if;

  if p_game = 'tic-tac-toe' then
    i := (p_move->>'cell')::int;
    if i is null or i not between 0 and 8 or b[i + 1] <> 0 then raise exception 'That square is not available.'; end if;
    b[i + 1] := v_value;
    v_won := (b[1]=v_value and b[2]=v_value and b[3]=v_value) or (b[4]=v_value and b[5]=v_value and b[6]=v_value)
      or (b[7]=v_value and b[8]=v_value and b[9]=v_value) or (b[1]=v_value and b[4]=v_value and b[7]=v_value)
      or (b[2]=v_value and b[5]=v_value and b[8]=v_value) or (b[3]=v_value and b[6]=v_value and b[9]=v_value)
      or (b[1]=v_value and b[5]=v_value and b[9]=v_value) or (b[3]=v_value and b[5]=v_value and b[7]=v_value);
    v_done := v_won or not (0 = any(b));
    if v_won then v_winners := array[p_seat]; end if;
    v_state := jsonb_build_object('board', to_jsonb(b), 'last', i);

  elsif p_game = 'connect-four' then
    c := (p_move->>'column')::int;
    if c is null or c not between 0 and 6 then raise exception 'Choose a column.'; end if;
    r := 5;
    while r >= 0 and b[r * 7 + c + 1] <> 0 loop r := r - 1; end loop;
    if r < 0 then raise exception 'That column is full.'; end if;
    b[r * 7 + c + 1] := v_value;
    for k in 1..4 loop
      dr := (array[0,1,1,1])[k]; dc := (array[1,0,1,-1])[k];
      n := 1;
      for i in 1..3 loop
        exit when r + dr*i not between 0 and 5 or c + dc*i not between 0 and 6 or b[(r + dr*i)*7 + c + dc*i + 1] <> v_value;
        n := n + 1;
      end loop;
      for i in 1..3 loop
        exit when r - dr*i not between 0 and 5 or c - dc*i not between 0 and 6 or b[(r - dr*i)*7 + c - dc*i + 1] <> v_value;
        n := n + 1;
      end loop;
      if n >= 4 then v_won := true; end if;
    end loop;
    v_done := v_won or not (0 = any(b));
    if v_won then v_winners := array[p_seat]; end if;
    v_state := jsonb_build_object('board', to_jsonb(b), 'last', r * 7 + c);

  elsif p_game = 'reversi' then
    i := (p_move->>'cell')::int;
    if i is null or i not between 0 and 63 then raise exception 'Choose a square.'; end if;
    v_flips := private.passogram_reversi_flips(b, i, v_value);
    if cardinality(v_flips) = 0 then raise exception 'That move does not capture any discs.'; end if;
    b[i + 1] := v_value;
    foreach k in array v_flips loop b[k + 1] := v_value; end loop;
    -- The opponent passes when they cannot move; the game ends when neither side can.
    if not exists (select 1 from generate_series(0, 63) g
                   where cardinality(private.passogram_reversi_flips(b, g, v_next + 1)) > 0) then
      if exists (select 1 from generate_series(0, 63) g
                 where cardinality(private.passogram_reversi_flips(b, g, v_value)) > 0) then
        v_next := p_seat;
      else
        v_done := true;
        n := (select count(*) from unnest(b) x where x = 1);
        k := (select count(*) from unnest(b) x where x = 2);
        if n > k then v_winners := array[0]; elsif k > n then v_winners := array[1]; end if;
      end if;
    end if;
    v_state := jsonb_build_object('board', to_jsonb(b), 'last', i);

  elsif p_game = 'dots-and-boxes' then
    select array_agg(x::int order by o) into h from jsonb_array_elements_text(p_state->'h') with ordinality t(x, o);
    select array_agg(x::int order by o) into v from jsonb_array_elements_text(p_state->'v') with ordinality t(x, o);
    select array_agg(x::int order by o) into boxes from jsonb_array_elements_text(p_state->'boxes') with ordinality t(x, o);
    v_edge := p_move->>'edge'; i := (p_move->>'index')::int;
    if v_edge is null or v_edge not in ('h','v') or i is null or i not between 0 and 19 then raise exception 'Choose a line.'; end if;
    if (v_edge = 'h' and h[i+1] <> 0) or (v_edge = 'v' and v[i+1] <> 0) then raise exception 'That line is already drawn.'; end if;
    if v_edge = 'h' then h[i+1] := v_value; else v[i+1] := v_value; end if;
    -- 4x4 boxes: h has 5 rows of 4, v has 4 rows of 5.
    for k in 0..15 loop
      r := k / 4; c := k % 4;
      if boxes[k+1] = 0 and h[r*4+c+1] <> 0 and h[(r+1)*4+c+1] <> 0 and v[r*5+c+1] <> 0 and v[r*5+c+2] <> 0 then
        boxes[k+1] := v_value; v_gained := v_gained + 1;
      end if;
    end loop;
    if v_gained > 0 then v_next := p_seat; end if;
    if not (0 = any(boxes)) then
      v_done := true;
      for k in 0..p_count-1 loop
        continue when k = any(p_out);
        n := (select count(*) from unnest(boxes) x where x = k + 1);
        if n > v_best then v_best := n; v_winners := array[k];
        elsif n = v_best then v_winners := v_winners || k; end if;
      end loop;
      -- Everyone still playing tied: a draw.
      if cardinality(v_winners) = p_count - cardinality(p_out) then v_winners := '{}'; end if;
    end if;
    v_state := jsonb_build_object('h', to_jsonb(h), 'v', to_jsonb(v), 'boxes', to_jsonb(boxes), 'last', v_edge || i);
  else
    raise exception 'This game is not available.';
  end if;

  return jsonb_build_object('state', v_state, 'turn', v_next, 'finished', v_done, 'winners', to_jsonb(v_winners));
end $$;

create or replace function private.passogram_game_require_user()
returns uuid language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered Passogram account is required.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- Updates stats, ratings and achievements once, when a match finishes.
create or replace function private.passogram_game_record_result(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.passogram_game_matches%rowtype;
  v_player uuid; v_other uuid;
  v_ratings int[] := '{}'; v_scores int[] := '{}';
  v_delta numeric; v_n int; i int; j int; v_outcome text;
  v_stats public.passogram_game_stats%rowtype;
  v_out int[];
begin
  select * into m from public.passogram_game_matches where id = p_match;
  v_n := cardinality(m.players);
  select coalesce(array_agg(x::int), '{}') into v_out from jsonb_array_elements_text(coalesce(m.state->'out', '[]')) x;

  for i in 1..v_n loop
    v_player := m.players[i];
    insert into public.passogram_game_stats (user_id, game_id)
      select v_player, m.game_id from auth.users u where u.id = v_player
      on conflict do nothing;
    v_ratings := v_ratings || coalesce((select rating from public.passogram_game_stats
      where user_id = v_player and game_id = m.game_id), 1000);
    -- 2 = winner, 1 = draw or runner-up, 0 = resigned or timed out.
    v_scores := v_scores || case when (i - 1) = any(v_out) then 0 when v_player = any(m.winners) then 2 else 1 end;
  end loop;

  for i in 1..v_n loop
    v_player := m.players[i];
    v_delta := 0;
    for j in 1..v_n loop
      continue when i = j;
      v_delta := v_delta + (case when v_scores[i] > v_scores[j] then 1 when v_scores[i] = v_scores[j] then 0.5 else 0 end)
        - 1 / (1 + power(10::numeric, (v_ratings[j] - v_ratings[i]) / 400.0));
    end loop;
    v_outcome := case when m.is_draw then 'draw' when v_player = any(m.winners) then 'win' else 'loss' end;

    update public.passogram_game_stats s set
      played = s.played + 1,
      wins = s.wins + (v_outcome = 'win')::int,
      losses = s.losses + (v_outcome = 'loss')::int,
      draws = s.draws + (v_outcome = 'draw')::int,
      rating = greatest(100, s.rating + round(32 * v_delta / (v_n - 1))::int),
      streak = case when v_outcome = 'win' then s.streak + 1 else 0 end,
      best_streak = greatest(s.best_streak, case when v_outcome = 'win' then s.streak + 1 else 0 end),
      updated_at = now()
    where s.user_id = v_player and s.game_id = m.game_id
    returning * into v_stats;
    continue when not found;

    insert into public.passogram_game_achievements (user_id, code)
    select v_player, a.code from (
      select 'first_game' as code, true as earned
      union all select 'first_win', v_outcome = 'win'
      union all select 'streak_3', v_stats.streak >= 3
      union all select 'streak_5', v_stats.streak >= 5
      union all select 'games_10', (select sum(played) from public.passogram_game_stats where user_id = v_player) >= 10
      union all select 'wins_25', (select sum(wins) from public.passogram_game_stats where user_id = v_player) >= 25
      union all select 'all_rounder', (select count(*) from public.passogram_game_stats where user_id = v_player and wins > 0) >= 3
      union all select 'group_champion', v_outcome = 'win' and v_n >= 3
    ) a where a.earned
    on conflict do nothing;
  end loop;
end $$;

create or replace function public.passogram_game_challenge(p_game text, p_opponents uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  v_catalog public.passogram_game_catalog%rowtype;
  v_opponents uuid[]; v_id uuid; v_opponent uuid;
begin
  select * into v_catalog from public.passogram_game_catalog where id = p_game and active;
  if not found then raise exception 'This game is not available.'; end if;

  select coalesce(array_agg(distinct x), '{}') into v_opponents
    from unnest(p_opponents) x where x is not null and x <> v_me;
  if cardinality(v_opponents) + 1 not between v_catalog.min_players and v_catalog.max_players then
    raise exception 'Choose the right number of opponents for this game.';
  end if;
  if (select count(*) from public.profiles where id = any(v_opponents)) <> cardinality(v_opponents) then
    raise exception 'That member could not be found.';
  end if;

  -- Serialise per challenger so the limits below cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('passogram-game:' || v_me::text, 0));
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

  -- The invitation is an ordinary private message, so the recipient's message
  -- request preference applies. If it rejects, the whole challenge rolls back.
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

-- Removes one seat from an active match (resignation or timeout).
create or replace function private.passogram_game_forfeit(p_match uuid, p_seat int, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.passogram_game_matches%rowtype;
  v_out int[]; v_left int[]; v_turn int; k int;
begin
  select * into m from public.passogram_game_matches where id = p_match for update;
  select coalesce(array_agg(x::int), '{}') into v_out from jsonb_array_elements_text(coalesce(m.state->'out', '[]')) x;
  if p_seat = any(v_out) then raise exception 'You have already left this game.'; end if;
  v_out := v_out || p_seat;
  select array_agg(g) into v_left from generate_series(0, cardinality(m.players) - 1) g where not (g = any(v_out));
  v_turn := m.turn;
  if v_turn = p_seat then
    for k in 1..cardinality(m.players) loop
      v_turn := (p_seat + k) % cardinality(m.players);
      exit when not (v_turn = any(v_out));
    end loop;
  end if;

  update public.passogram_game_matches set
    state = state || jsonb_build_object('out', to_jsonb(v_out)),
    turn = v_turn,
    status = case when cardinality(v_left) = 1 then 'finished' else 'active' end,
    winners = case when cardinality(v_left) = 1 then array[players[v_left[1] + 1]] else '{}' end,
    end_reason = case when cardinality(v_left) = 1 then p_reason end,
    finished_at = case when cardinality(v_left) = 1 then now() end,
    turn_started_at = case when m.turn = p_seat then now() else turn_started_at end,
    updated_at = now(), version = version + 1
  where id = p_match;
  if cardinality(v_left) = 1 then perform private.passogram_game_record_result(p_match); end if;
end $$;

create or replace function public.passogram_game_resign(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
begin
  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) or m.status <> 'active' then raise exception 'This game is not in play.'; end if;
  perform private.passogram_game_forfeit(p_match, array_position(m.players, v_me) - 1, 'resigned');
end $$;

-- Stops abandoned games from staying open forever.
create or replace function public.passogram_game_claim_timeout(p_match uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.passogram_game_require_user();
  m public.passogram_game_matches%rowtype;
begin
  select * into m from public.passogram_game_matches where id = p_match for update;
  if not found or not (v_me = any(m.players)) or m.status <> 'active' then raise exception 'This game is not in play.'; end if;
  if m.players[m.turn + 1] = v_me
     or (array_position(m.players, v_me) - 1) in (select x::int from jsonb_array_elements_text(coalesce(m.state->'out', '[]')) x)
     or m.turn_started_at > now() - interval '72 hours' then
    raise exception 'A turn can be claimed after 72 hours without a move.';
  end if;
  perform private.passogram_game_forfeit(p_match, m.turn, 'timeout');
end $$;

alter table public.passogram_game_catalog enable row level security;
alter table public.passogram_game_matches enable row level security;
alter table public.passogram_game_stats enable row level security;
alter table public.passogram_game_achievements enable row level security;

revoke all on public.passogram_game_catalog, public.passogram_game_matches,
  public.passogram_game_stats, public.passogram_game_achievements from public, anon, authenticated;
grant select on public.passogram_game_catalog, public.passogram_game_matches,
  public.passogram_game_stats, public.passogram_game_achievements to authenticated;

drop policy if exists "Members read the game catalog" on public.passogram_game_catalog;
create policy "Members read the game catalog" on public.passogram_game_catalog
  for select to authenticated using (true);
drop policy if exists "Players read their own matches" on public.passogram_game_matches;
create policy "Players read their own matches" on public.passogram_game_matches
  for select to authenticated using (
    (select auth.uid()) = any(players) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'true');
drop policy if exists "Members read game rankings" on public.passogram_game_stats;
create policy "Members read game rankings" on public.passogram_game_stats
  for select to authenticated using (coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'true');
drop policy if exists "Members read game achievements" on public.passogram_game_achievements;
create policy "Members read game achievements" on public.passogram_game_achievements
  for select to authenticated using (coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'true');

revoke all on function private.passogram_game_initial_state(text), private.passogram_reversi_flips(int[], int, int),
  private.passogram_game_apply(text, jsonb, int, int, jsonb, int[]), private.passogram_game_require_user(),
  private.passogram_game_record_result(uuid), private.passogram_game_forfeit(uuid, int, text)
  from public, anon, authenticated;

revoke all on function public.passogram_game_challenge(text, uuid[]), public.passogram_game_respond(uuid, boolean),
  public.passogram_game_cancel(uuid), public.passogram_game_move(uuid, jsonb, integer),
  public.passogram_game_resign(uuid), public.passogram_game_claim_timeout(uuid) from public, anon;
grant execute on function public.passogram_game_challenge(text, uuid[]), public.passogram_game_respond(uuid, boolean),
  public.passogram_game_cancel(uuid), public.passogram_game_move(uuid, jsonb, integer),
  public.passogram_game_resign(uuid), public.passogram_game_claim_timeout(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'passogram_game_matches') then
    alter publication supabase_realtime add table public.passogram_game_matches;
  end if;
end $$;
