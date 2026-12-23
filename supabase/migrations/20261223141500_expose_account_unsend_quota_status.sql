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
    select group_id into v_group_id
      from public.passogram_group_messages
     where id = p_message_id and sender_id = v_user_id and deleted_at is null;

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
     where id = p_message_id and sender_id = v_user_id and deleted_at is null
    returning id into v_deleted_id;
  end if;

  if v_deleted_id is null then
    raise exception 'MESSAGE_NOT_OWNED_OR_UNAVAILABLE';
  end if;

  insert into public.passogram_message_unsend_events(user_id) values (v_user_id);
  return greatest(0, 8 - v_recent_count);
end;
$$;

create or replace function public.get_passogram_unsend_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_used integer := 0;
  v_available_at timestamptz := null;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'AUTH_REQUIRED';
  end if;

  select count(*)::integer into v_used
    from public.passogram_message_unsend_events
   where user_id = v_user_id
     and created_at > pg_catalog.now() - interval '1 hour';

  if v_used >= 9 then
    select min(recent.created_at) + interval '1 hour'
      into v_available_at
      from (
        select created_at
          from public.passogram_message_unsend_events
         where user_id = v_user_id
           and created_at > pg_catalog.now() - interval '1 hour'
         order by created_at desc
         limit 9
      ) as recent;
  end if;

  return pg_catalog.jsonb_build_object(
    'used', v_used,
    'remaining', greatest(0, 9 - v_used),
    'available_at', v_available_at
  );
end;
$$;

revoke all on function public.get_passogram_unsend_status() from public, anon;
grant execute on function public.get_passogram_unsend_status() to authenticated;
