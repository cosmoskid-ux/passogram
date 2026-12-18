create or replace function public.get_profile_follow_list(p_profile_id uuid, p_direction text)
returns table (
  id uuid,
  username text,
  full_name text,
  avatar_url text,
  is_private boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_viewer uuid := auth.uid();
  v_private boolean;
begin
  if v_viewer is null then
    raise exception 'Authentication required';
  end if;
  if p_direction not in ('followers', 'following') then
    raise exception 'Invalid follow-list direction';
  end if;

  select p.is_private into v_private
  from public.profiles p where p.id = p_profile_id;
  if not found then
    return;
  end if;

  if v_private and p_profile_id <> v_viewer and not exists (
    select 1 from public.follows f
    where f.follower_id = v_viewer and f.following_id = p_profile_id
  ) then
    return;
  end if;

  if p_direction = 'followers' then
    return query
      select p.id, p.username, p.full_name, p.avatar_url, p.is_private
      from public.follows f
      join public.profiles p on p.id = f.follower_id
      where f.following_id = p_profile_id
      order by f.created_at desc;
  else
    return query
      select p.id, p.username, p.full_name, p.avatar_url, p.is_private
      from public.follows f
      join public.profiles p on p.id = f.following_id
      where f.follower_id = p_profile_id
      order by f.created_at desc;
  end if;
end;
$$;

revoke all on function public.get_profile_follow_list(uuid, text) from public, anon, authenticated;
grant execute on function public.get_profile_follow_list(uuid, text) to authenticated;
