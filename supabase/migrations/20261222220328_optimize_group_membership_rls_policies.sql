drop policy "Group admins can add members" on public.passogram_group_members;
create policy "Registered group admins can add members"
on public.passogram_group_members for insert to authenticated
with check (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_admin(group_id))
);

drop policy "Registered group admins can update member roles" on public.passogram_group_members;
create policy "Registered group admins can update member roles"
on public.passogram_group_members for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(group_id)))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(group_id)));

drop policy "Registered group members can view member identities" on public.passogram_group_members;
create policy "Registered group members can view member identities"
on public.passogram_group_members for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_member(group_id)));

drop policy "Registered members can leave or admins can remove members" on public.passogram_group_members;
create policy "Registered members can leave or admins can remove members"
on public.passogram_group_members for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (user_id=(select auth.uid()) or (select private.is_passogram_group_admin(group_id))));

drop policy "Registered group members can read messages" on public.passogram_group_messages;
create policy "Registered group members can read messages"
on public.passogram_group_messages for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_member(group_id)));

drop policy "Group members can send messages as themselves" on public.passogram_group_messages;
create policy "Registered group members can send messages as themselves"
on public.passogram_group_messages for insert to authenticated
with check (sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id)) and (select auth.jwt()->>'is_anonymous') is distinct from 'true');

drop policy "Registered senders can edit their own group messages" on public.passogram_group_messages;
create policy "Registered senders can edit their own group messages"
on public.passogram_group_messages for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id)))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id)));

drop policy "Registered senders can delete their own group messages" on public.passogram_group_messages;
create policy "Registered senders can delete their own group messages"
on public.passogram_group_messages for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and (select private.is_passogram_group_member(group_id)));

drop policy "Registered group admins can update group details" on public.passogram_groups;
create policy "Registered group admins can update group details"
on public.passogram_groups for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(id)))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (select private.is_passogram_group_admin(id)));

drop policy "Registered members and creators can view groups" on public.passogram_groups;
create policy "Registered members and creators can view groups"
on public.passogram_groups for select to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (created_by=(select auth.uid()) or (select private.is_passogram_group_member(id))));

drop policy "Registered users can delete their own group media" on storage.objects;
create policy "Registered users can delete their own group media"
on storage.objects for delete to authenticated
using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',2)=(select auth.uid())::text and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid)));

drop policy "Registered group members can upload their own group media" on storage.objects;
create policy "Registered group members can upload their own group media"
on storage.objects for insert to authenticated
with check (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and split_part(name,'/',2)=(select auth.uid())::text and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid)));

drop policy "Registered group members can view group media" on storage.objects;
create policy "Registered group members can view group media"
on storage.objects for select to authenticated
using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (select private.is_passogram_group_member(split_part(name,'/',1)::uuid)));