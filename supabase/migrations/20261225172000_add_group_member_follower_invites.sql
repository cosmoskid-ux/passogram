create or replace function public.add_passogram_group_members_from_followers(target_group_id uuid,target_user_ids uuid[])
returns integer language plpgsql security invoker set search_path=public as $
declare caller_id uuid:=auth.uid(); added_ids uuid[]; added_names text; caller_name text; added_count integer:=0;
begin
 if caller_id is null then raise exception 'Sign in to add people to a group.'; end if;
 if target_user_ids is null or cardinality(target_user_ids)=0 then return 0; end if;
 if cardinality(target_user_ids)>50 then raise exception 'You can add up to 50 people at a time.'; end if;
 if not exists(select 1 from public.passogram_group_members where group_id=target_group_id and user_id=caller_id) then raise exception 'Only current group members can add people.'; end if;
 if exists(select 1 from unnest(target_user_ids) selected(user_id) where not exists(select 1 from public.follows f where f.follower_id=selected.user_id and f.following_id=caller_id)) then raise exception 'You can only add people who follow you.'; end if;
 with candidates as (
  select distinct selected.user_id from unnest(target_user_ids) selected(user_id)
  where selected.user_id<>caller_id and not exists(select 1 from public.passogram_group_members m where m.group_id=target_group_id and m.user_id=selected.user_id)
 ), inserted as (
  insert into public.passogram_group_members(group_id,user_id,role,added_by)
  select target_group_id,c.user_id,'Member',caller_id from candidates c on conflict do nothing returning user_id
 ) select coalesce(array_agg(user_id),'{}'::uuid[]),count(*)::integer into added_ids,added_count from inserted;
 if added_count>0 then
  select coalesce(full_name,username,'A group member') into caller_name from public.profiles where id=caller_id;
  select string_agg(coalesce(full_name,username,'Passogram member'),', ' order by coalesce(full_name,username,'Passogram member')) into added_names from public.profiles where id=any(added_ids);
  insert into public.passogram_group_messages(group_id,sender_id,body) values(target_group_id,caller_id,'[[PASSOGRAM_GROUP_SYSTEM]]'||coalesce(caller_name,'A group member')||' added '||coalesce(added_names,'new members')||' to the group.');
 end if;
 return added_count;
end; $$;
create policy "Registered group members can add their followers"
on public.passogram_group_members
for insert to authenticated
with check (
  ((select auth.jwt() ->> 'is_anonymous') is distinct from 'true')
  and role = 'Member'
  and added_by = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
  and exists (
    select 1 from public.follows f
    where f.follower_id = passogram_group_members.user_id
      and f.following_id = (select auth.uid())
  )
);

revoke all on function public.add_passogram_group_members_from_followers(uuid,uuid[]) from public;
grant execute on function public.add_passogram_group_members_from_followers(uuid,uuid[]) to authenticated;
