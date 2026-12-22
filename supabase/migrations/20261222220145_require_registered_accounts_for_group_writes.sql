drop policy "Group admins can update group details" on public.passogram_groups;
create policy "Registered group admins can update group details"
on public.passogram_groups for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_admin(id))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_admin(id));

drop policy "Group creators can delete their groups" on public.passogram_groups;
create policy "Registered group creators can delete their groups"
on public.passogram_groups for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and created_by=(select auth.uid()));

drop policy "Group admins can update member roles" on public.passogram_group_members;
create policy "Registered group admins can update member roles"
on public.passogram_group_members for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_admin(group_id))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_admin(group_id));

drop policy "Members can leave or admins can remove members" on public.passogram_group_members;
create policy "Registered members can leave or admins can remove members"
on public.passogram_group_members for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and (user_id=(select auth.uid()) or private.is_passogram_group_admin(group_id)));

drop policy "Senders can edit their own group messages" on public.passogram_group_messages;
create policy "Registered senders can edit their own group messages"
on public.passogram_group_messages for update to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and private.is_passogram_group_member(group_id))
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and private.is_passogram_group_member(group_id));

drop policy "Senders can delete their own group messages" on public.passogram_group_messages;
create policy "Registered senders can delete their own group messages"
on public.passogram_group_messages for delete to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and sender_id=(select auth.uid()) and private.is_passogram_group_member(group_id));