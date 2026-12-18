create or replace function public.get_profile_follow_stats(p_profile_id uuid)
returns table (
  followers_count bigint,
  following_count bigint,
  is_following boolean,
  follows_you boolean,
  request_status text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    (select count(*) from public.follows f where f.following_id = p_profile_id),
    (select count(*) from public.follows f where f.follower_id = p_profile_id),
    exists(select 1 from public.follows f where f.follower_id = v_viewer and f.following_id = p_profile_id),
    exists(select 1 from public.follows f where f.follower_id = p_profile_id and f.following_id = v_viewer),
    (select r.status from public.follow_requests r
      where r.requester_id = v_viewer and r.recipient_id = p_profile_id
      order by r.created_at desc limit 1);
end;
$$;

revoke all on function public.get_profile_follow_stats(uuid) from public, anon, authenticated;
grant execute on function public.get_profile_follow_stats(uuid) to authenticated;
