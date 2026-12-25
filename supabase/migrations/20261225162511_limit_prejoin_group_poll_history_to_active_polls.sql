create policy "Group polls visible only from join time or while active"
on public.passogram_polls
as restrictive
for select
to authenticated
using (
  context_type <> 'group'
  or exists (
    select 1
    from public.passogram_group_members gm
    where gm.group_id = passogram_polls.context_id
      and gm.user_id = (select auth.uid())
      and (
        passogram_polls.created_at >= gm.joined_at
        or passogram_polls.expires_at > now()
      )
  )
);