-- Allow the sender to Unsend their own message even after Delete for everyone
-- has replaced it with the "This message was deleted" placeholder.
create or replace function public.unsend_passogram_message(
  p_message_id uuid,
  p_message_type text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_recent_count integer := 0;
  v_group_id uuid;
  v_deleted_id uuid;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_message_type is null or p_message_type not in ('direct', 'group') then
    raise exception 'INVALID_MESSAGE_TYPE';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));

  select count(*)::integer into v_recent_count
    from public.passogram_message_unsend_events
   where user_id = v_user_id
     and created_at > pg_catalog.now() - interval '1 hour';

  if v_recent_count >= 9 then
    raise exception 'UNSEND_LIMIT_REACHED';
  end if;

  if p_message_type = 'direct' then
    delete from public.direct_messages
     where id = p_message_id and sender_id = v_user_id
    returning id into v_deleted_id;
  else
    -- Deliberately do not filter deleted_at: deleted placeholders remain unsendable
    -- only by their original sender, and still consume the shared account quota.
    select group_id into v_group_id
      from public.passogram_group_messages
     where id = p_message_id and sender_id = v_user_id;

    if v_group_id is null then
      raise exception 'MESSAGE_NOT_OWNED_OR_UNAVAILABLE';
    end if;
    if not private.is_passogram_group_member(v_group_id, v_user_id) then
      raise exception 'GROUP_MEMBERSHIP_REQUIRED';
    end if;

    update public.passogram_group_messages
       set reply_to = null
     where group_id = v_group_id and reply_to = p_message_id;

    delete from public.passogram_group_messages
     where id = p_message_id and sender_id = v_user_id
    returning id into v_deleted_id;
  end if;

  if v_deleted_id is null then
    raise exception 'MESSAGE_NOT_OWNED_OR_UNAVAILABLE';
  end if;

  insert into public.passogram_message_unsend_events(user_id) values (v_user_id);
  return greatest(0, 8 - v_recent_count);
end;
$$;

revoke all on function public.unsend_passogram_message(uuid, text) from public, anon;
grant execute on function public.unsend_passogram_message(uuid, text) to authenticated;

-- Group subscribers filter message changes by group_id. FULL replica identity
-- ensures DELETE events retain group_id so all participants receive Unsend updates.
alter table public.passogram_group_messages replica identity full;
