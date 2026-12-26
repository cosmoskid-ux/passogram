create or replace function public.get_profile_activity(p_user_ids uuid[])
returns table (user_id uuid, is_online boolean, last_active_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.user_id,
    (a.is_online and a.last_active_at > now() - interval '90 seconds'
      and coalesce(pref.show_online_status, true)) as is_online,
    case
      when coalesce(pref.show_last_active, true)
       and not (a.is_online and a.last_active_at > now() - interval '90 seconds')
      then a.last_active_at
      else null
    end as last_active_at
  from public.profile_activity as a
  left join public.profile_activity_preferences as pref on pref.user_id = a.user_id
  where a.user_id = any(coalesce(p_user_ids, array[]::uuid[]))
    and auth.uid() is not null
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true';
$$;
revoke all on function public.get_profile_activity(uuid[]) from public, anon;
grant execute on function public.get_profile_activity(uuid[]) to authenticated;
