drop policy "Registered group members can view their groups" on public.passogram_groups;
create policy "Registered members and creators can view groups"
on public.passogram_groups for select to authenticated
using (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (created_by = (select auth.uid()) or private.is_passogram_group_member(id))
);