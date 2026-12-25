revoke execute on function public.add_passogram_group_members_from_followers(uuid,uuid[]) from anon;
revoke execute on function public.add_passogram_group_members_from_followers(uuid,uuid[]) from public;
grant execute on function public.add_passogram_group_members_from_followers(uuid,uuid[]) to authenticated;