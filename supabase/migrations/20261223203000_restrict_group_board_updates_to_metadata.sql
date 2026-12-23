revoke update on public.passogram_group_board_items from authenticated;
grant update (metadata) on public.passogram_group_board_items to authenticated;

drop policy if exists "Board item creators or admins can update board items" on public.passogram_group_board_items;
create policy "Registered group members can update board metadata"
on public.passogram_group_board_items for update to authenticated
using (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
)
with check (
  (select private.is_passogram_group_member(group_id, (select auth.uid())))
);
