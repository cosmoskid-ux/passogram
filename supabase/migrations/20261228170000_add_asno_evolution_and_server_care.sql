-- ASNO care is recorded server-side so rapid client taps cannot inflate evolution points.
-- Each care type can award one point every four hours.
update public.asno_companions
set form_stage = case
  when care_points >= 1000 then 'legendary'
  when care_points >= 600 then 'rare'
  when care_points >= 300 then 'advanced'
  when care_points >= 100 then 'young'
  else 'baby'
end
where form_stage is distinct from case
  when care_points >= 1000 then 'legendary'
  when care_points >= 600 then 'rare'
  when care_points >= 300 then 'advanced'
  when care_points >= 100 then 'young'
  else 'baby'
end;

-- Prevent clients from directly editing care totals or care meters.
revoke update on public.asno_companions from authenticated;
grant update (color, outfit, display_name, hibernating, updated_at)
  on public.asno_companions to authenticated;

drop policy if exists "Users can create their own ASNO choice" on public.asno_companions;
create policy "Users can create their own ASNO choice"
  on public.asno_companions for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
    and care_points = 0
    and form_stage = 'baby'
    and food_level = 100
    and water_level = 100
    and last_fed_at is null
    and last_watered_at is null
  );

create or replace function public.asno_record_care(p_kind text)
returns setof public.asno_companions
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_asno public.asno_companions%rowtype;
  v_now timestamptz := now();
begin
  if v_user_id is null
     or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'A registered Passogram account is required';
  end if;

  if p_kind not in ('food', 'water') then
    raise exception 'Unsupported ASNO care action';
  end if;

  select * into v_asno
  from public.asno_companions
  where user_id = v_user_id
  for update;

  if not found or v_asno.adoption_status <> 'adopted' then
    raise exception 'An adopted ASNO is required';
  end if;

  if v_asno.hibernating then
    raise exception 'Wake ASNO before providing care';
  end if;

  if p_kind = 'food' then
    if v_asno.last_fed_at is null or v_asno.last_fed_at <= v_now - interval '4 hours' then
      update public.asno_companions
      set food_level = least(100, food_level + 25),
          care_points = care_points + 1,
          last_fed_at = v_now,
          form_stage = case
            when care_points + 1 >= 1000 then 'legendary'
            when care_points + 1 >= 600 then 'rare'
            when care_points + 1 >= 300 then 'advanced'
            when care_points + 1 >= 100 then 'young'
            else 'baby'
          end,
          updated_at = v_now
      where user_id = v_user_id;
    end if;
  else
    if v_asno.last_watered_at is null or v_asno.last_watered_at <= v_now - interval '4 hours' then
      update public.asno_companions
      set water_level = least(100, water_level + 25),
          care_points = care_points + 1,
          last_watered_at = v_now,
          form_stage = case
            when care_points + 1 >= 1000 then 'legendary'
            when care_points + 1 >= 600 then 'rare'
            when care_points + 1 >= 300 then 'advanced'
            when care_points + 1 >= 100 then 'young'
            else 'baby'
          end,
          updated_at = v_now
      where user_id = v_user_id;
    end if;
  end if;

  return query
    select * from public.asno_companions where user_id = v_user_id;
end;
$$;

revoke all on function public.asno_record_care(text) from public;
revoke all on function public.asno_record_care(text) from anon;
grant execute on function public.asno_record_care(text) to authenticated;

comment on function public.asno_record_care(text) is
  'Records one ASNO food or water care point per care type every four hours and advances the companion through approved cumulative evolution thresholds.';
