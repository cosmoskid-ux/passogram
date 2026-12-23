create or replace function public.clear_passogram_group_chat(target_group_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_message_count integer;
begin
  if (select auth.uid()) is null
     or (select auth.jwt()->>'is_anonymous') = 'true' then
    raise exception 'A registered Passogram account is required.';
  end if;

  if not private.is_passogram_group_admin(target_group_id, (select auth.uid())) then
    raise exception 'Only a group admin can clear this chat.';
  end if;

  update public.passogram_group_live_drawings
  set deleted_at = coalesce(deleted_at, now())
  where group_id = target_group_id
    and deleted_at is null;

  delete from public.passogram_group_messages
  where group_id = target_group_id;

  get diagnostics deleted_message_count = row_count;
  return deleted_message_count;
end;
$$;

revoke all on function public.clear_passogram_group_chat(uuid) from public, anon;
grant execute on function public.clear_passogram_group_chat(uuid) to authenticated;
