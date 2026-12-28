-- Keep the ASNO invitation choices aligned with the colours offered by the client.
alter table public.asno_companions
  drop constraint if exists asno_companions_color_check;

alter table public.asno_companions
  add constraint asno_companions_color_check
  check (color = any (array[
    'mint-green', 'royal-purple', 'ocean-blue', 'emerald',
    'golden', 'rose', 'silver'
  ]::text[]));

create or replace function public.asno_adopt(
  p_color text,
  p_outfit text,
  p_display_name text default null
)
returns setof public.asno_companions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_asno public.asno_companions%rowtype;
  v_name text := nullif(btrim(p_display_name), '');
begin
  if v_user_id is null
     or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'A registered Passogram account is required';
  end if;

  if p_color is null or p_color not in (
    'mint-green', 'royal-purple', 'ocean-blue', 'emerald',
    'golden', 'rose', 'silver'
  ) then
    raise exception 'Choose a valid ASNO colour';
  end if;

  if p_outfit is null or p_outfit not in (
    'none', 'space-explorer', 'royal', 'casual', 'futuristic'
  ) then
    raise exception 'Choose a valid ASNO outfit';
  end if;

  if v_name is not null and char_length(v_name) > 20 then
    raise exception 'ASNO name must be 20 characters or fewer';
  end if;

  insert into public.asno_companions (
    user_id, adoption_status, color, outfit, display_name,
    hibernating, food_level, water_level, care_points, form_stage, adopted_at
  ) values (
    v_user_id, 'adopted', p_color, p_outfit, v_name,
    false, 100, 100, 0, 'baby', now()
  )
  on conflict (user_id) do nothing;

  select * into v_asno
  from public.asno_companions
  where user_id = v_user_id;

  if not found or v_asno.adoption_status <> 'adopted' then
    raise exception 'This account already has a saved ASNO choice';
  end if;

  return next v_asno;
end;
$$;

revoke all on function public.asno_adopt(text, text, text) from public;
revoke all on function public.asno_adopt(text, text, text) from anon;
grant execute on function public.asno_adopt(text, text, text) to authenticated;

-- Persist a user's rejection through the same authenticated server-side boundary.
create or replace function public.asno_decline()
returns setof public.asno_companions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_asno public.asno_companions%rowtype;
begin
  if v_user_id is null
     or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'A registered Passogram account is required';
  end if;

  insert into public.asno_companions (
    user_id, adoption_status, color, outfit, hibernating,
    food_level, water_level, care_points, form_stage
  ) values (
    v_user_id, 'declined', 'royal-purple', 'none',
    false, 100, 100, 0, 'baby'
  )
  on conflict (user_id) do nothing;

  select * into v_asno
  from public.asno_companions
  where user_id = v_user_id;

  if not found or v_asno.adoption_status <> 'declined' then
    raise exception 'An ASNO has already been adopted on this account';
  end if;

  return next v_asno;
end;
$$;

revoke all on function public.asno_decline() from public;
revoke all on function public.asno_decline() from anon;
grant execute on function public.asno_decline() to authenticated;
