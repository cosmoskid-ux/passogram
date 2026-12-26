-- Private Chat activity status with per-member privacy controls.
create table if not exists public.profile_activity_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  show_online_status boolean not null default true,
  show_last_active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.profile_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_online boolean not null default false,
  last_active_at timestamptz not null default now()
);
alter table public.profile_activity_preferences enable row level security;
alter table public.profile_activity enable row level security;
grant select, insert, update on public.profile_activity_preferences to authenticated;
grant select, insert, update on public.profile_activity to authenticated;
revoke all on public.profile_activity_preferences from anon;
revoke all on public.profile_activity from anon;
drop policy if exists "Members manage their own activity preferences" on public.profile_activity_preferences;
create policy "Members manage their own activity preferences"
on public.profile_activity_preferences for all to authenticated
using ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true')
with check ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true');
drop policy if exists "Members manage their own activity heartbeat" on public.profile_activity;
create policy "Members manage their own activity heartbeat"
on public.profile_activity for all to authenticated
using ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true')
with check ((select auth.uid()) = user_id and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true');
create or replace function public.set_profile_activity(p_is_online boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered Passogram account is required' using errcode = '42501';
  end if;
  insert into public.profile_activity (user_id, is_online, last_active_at)
  values (v_user_id, coalesce(p_is_online, false), now())
  on conflict (user_id) do update set is_online = excluded.is_online, last_active_at = now();
end;
$$;
create or replace function public.get_profile_activity(p_user_ids uuid[])
returns table (user_id uuid, is_online boolean, last_active_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.user_id,
    (a.is_online and a.last_active_at > now() - interval '90 seconds'
      and coalesce(pref.show_online_status, true)) as is_online,
    case when coalesce(pref.show_last_active, true) then a.last_active_at else null end as last_active_at
  from public.profile_activity as a
  left join public.profile_activity_preferences as pref on pref.user_id = a.user_id
  where a.user_id = any(coalesce(p_user_ids, array[]::uuid[]))
    and auth.uid() is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true';
$$;
revoke all on function public.set_profile_activity(boolean) from public, anon;
revoke all on function public.get_profile_activity(uuid[]) from public, anon;
grant execute on function public.set_profile_activity(boolean) to authenticated;
grant execute on function public.get_profile_activity(uuid[]) to authenticated;
