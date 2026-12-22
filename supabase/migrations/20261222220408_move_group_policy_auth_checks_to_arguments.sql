create or replace function private.is_passogram_group_member(target_group uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.passogram_group_members m where m.group_id=target_group and m.user_id=target_user);
$$;
create or replace function private.is_passogram_group_admin(target_group uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.passogram_groups g where g.id=target_group and g.created_by=target_user)
    or exists (select 1 from public.passogram_group_members m where m.group_id=target_group and m.user_id=target_user and m.role='Admin');
$$;
revoke all on function private.is_passogram_group_member(uuid,uuid) from public;
revoke all on function private.is_passogram_group_admin(uuid,uuid) from public;
grant execute on function private.is_passogram_group_member(uuid,uuid) to authenticated;
grant execute on function private.is_passogram_group_admin(uuid,uuid) to authenticated;

drop policy "Registered group admins can add members" on public.passogram_group_members;
drop policy "Registered group admins can update member roles" on public.passogram_group_members;
drop policy "Registered group members can view member identities" on public.passogram_group_members;
drop policy "Registered members can leave or admins can remove members" on public.passogram_group_members;
drop policy "Registered group members can read messages" on public.passogram_group_messages;
drop policy "Registered group members can send messages as themselves" on public.passogram_group_messages;
drop policy "Registered senders can edit their own group messages" on public.passogram_group_messages;
drop policy "Registered senders can delete their own group messages" on public.passogram_group_messages;
drop policy "Registered group admins can update group details" on public.passogram_groups;
drop policy "Registered members and creators can view groups" on public.passogram_groups;
drop policy "Registered group members can view group media" on storage.objects;
drop policy "Registered group members can upload their own group media" on storage.objects;
drop policy "Registered users can delete their own group media" on storage.objects;

drop function private.is_passogram_group_member(uuid);
drop function private.is_passogram_group_admin(uuid);

create policy "Registered group admins can add members" on public.passogram_group_members for insert to authenticated
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(group_id,(select auth.uid()))));
create policy "Registered group admins can update member roles" on public.passogram_group_members for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(group_id,(select auth.uid()))))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(group_id,(select auth.uid()))));
create policy "Registered group members can view member identities" on public.passogram_group_members for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_member(group_id,(select auth.uid()))));
create policy "Registered members can leave or admins can remove members" on public.passogram_group_members for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (user_id=(select auth.uid()) or (select private.is_passogram_group_admin(group_id,(select auth.uid())))));

create policy "Registered group members can read messages" on public.passogram_group_messages for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_member(group_id,(select auth.uid()))));
create policy "Registered group members can send messages as themselves" on public.passogram_group_messages for insert to authenticated
with check (sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id,(select auth.uid()))) and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy "Registered senders can edit their own group messages" on public.passogram_group_messages for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id,(select auth.uid()))))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id,(select auth.uid()))));
create policy "Registered senders can delete their own group messages" on public.passogram_group_messages for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id,(select auth.uid()))));

create policy "Registered group admins can update group details" on public.passogram_groups for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(id,(select auth.uid()))))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(id,(select auth.uid()))));
create policy "Registered members and creators can view groups" on public.passogram_groups for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (created_by=(select auth.uid()) or (select private.is_passogram_group_member(id,(select auth.uid())))));

create policy "Registered group members can view group media" on storage.objects for select to authenticated
using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid,(select auth.uid()))));
create policy "Registered group members can upload their own group media" on storage.objects for insert to authenticated
with check (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and split_part(name,'/',2)=(select auth.uid())::text and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid,(select auth.uid()))));
create policy "Registered users can delete their own group media" on storage.objects for delete to authenticated
using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',2)=(select auth.uid())::text and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid,(select auth.uid()))));