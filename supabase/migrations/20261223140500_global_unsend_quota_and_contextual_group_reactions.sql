create table if not exists public.passogram_message_unsend_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists passogram_message_unsend_events_user_time_idx
  on public.passogram_message_unsend_events(user_id, created_at desc);

alter table public.passogram_message_unsend_events enable row level security;
revoke all on table public.passogram_message_unsend_events from anon, authenticated;

-- Keep direct deletes behind explicit server-side actions so the Unsend quota cannot be bypassed.
drop policy if exists "Signed-in senders can delete own direct messages" on public.direct_messages;

-- Drawing cleanup remains available, but ordinary group-message removal must use the quota RPC.
drop policy if exists "Senders can unsend recent messages or remove own drawings" on public.passogram_group_messages;
create policy "Senders can delete their own group drawings"
  on public.passogram_group_messages
  for delete
  to authenticated
  using (
    sender_id = (select auth.uid())
    and private.is_passogram_group_member(group_id, (select auth.uid()))
    and attachment_type = 'drawing'
  );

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

  if p_message_type not in ('direct', 'group') then
    raise exception 'INVALID_MESSAGE_TYPE';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  select count(*)::integer
    into v_recent_count
    from public.passogram_message_unsend_events
   where user_id = v_user_id
     and created_at > pg_catalog.now() - interval '1 hour';

  if v_recent_count >= 9 then
    raise exception 'UNSEND_LIMIT_REACHED';
  end if;

  if p_message_type = 'direct' then
    delete from public.direct_messages
     where id = p_message_id
       and sender_id = v_user_id
    returning id into v_deleted_id;
  else
    select group_id
      into v_group_id
      from public.passogram_group_messages
     where id = p_message_id
       and sender_id = v_user_id
       and deleted_at is null;

    if v_group_id is null then
      raise exception 'MESSAGE_NOT_OWNED_OR_UNAVAILABLE';
    end if;

    if not private.is_passogram_group_member(v_group_id, v_user_id) then
      raise exception 'GROUP_MEMBERSHIP_REQUIRED';
    end if;

    -- Preserve replies as messages while detaching the removed original.
    update public.passogram_group_messages
       set reply_to = null
     where group_id = v_group_id
       and reply_to = p_message_id;

    delete from public.passogram_group_messages
     where id = p_message_id
       and sender_id = v_user_id
       and deleted_at is null
    returning id into v_deleted_id;
  end if;

  if v_deleted_id is null then
    raise exception 'MESSAGE_NOT_OWNED_OR_UNAVAILABLE';
  end if;

  insert into public.passogram_message_unsend_events(user_id)
  values (v_user_id);

  return greatest(0, 8 - v_recent_count);
end;
$$;

revoke all on function public.unsend_passogram_message(uuid, text) from public, anon;
grant execute on function public.unsend_passogram_message(uuid, text) to authenticated;

-- Preserve the existing direct-chat "Delete for everyone" action separately from quota-limited Unsend.
create or replace function public.delete_passogram_direct_message(p_message_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_deleted_id uuid;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'AUTH_REQUIRED';
  end if;

  delete from public.direct_messages
   where id = p_message_id
     and sender_id = v_user_id
  returning id into v_deleted_id;

  return v_deleted_id is not null;
end;
$$;

revoke all on function public.delete_passogram_direct_message(uuid) from public, anon;
grant execute on function public.delete_passogram_direct_message(uuid) to authenticated;
