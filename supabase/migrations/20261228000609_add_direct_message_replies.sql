-- Persist a direct-message reply reference without embedding another user's message
-- content in the new message body. The original can be deleted independently;
-- the UI then displays an unavailable-original placeholder.
alter table public.direct_messages
  add column if not exists reply_to_id uuid;

create index if not exists direct_messages_reply_to_id_idx
  on public.direct_messages (reply_to_id)
  where reply_to_id is not null;

create or replace function public.guard_direct_message_reply_reference()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_target_sender uuid;
  v_target_recipient uuid;
begin
  if tg_op = 'UPDATE'
     and new.reply_to_id is distinct from old.reply_to_id
     and auth.uid() is distinct from old.sender_id then
    raise exception 'Only the sender can change a reply reference'
      using errcode = '42501';
  end if;

  if new.reply_to_id is null then
    return new;
  end if;

  if new.reply_to_id = new.id then
    raise exception 'A message cannot reply to itself'
      using errcode = '23514';
  end if;

  select sender_id, recipient_id
    into v_target_sender, v_target_recipient
  from public.direct_messages
  where id = new.reply_to_id;

  if not found then
    raise exception 'The original message is unavailable'
      using errcode = '23503';
  end if;

  if not (
    (v_target_sender = new.sender_id and v_target_recipient = new.recipient_id)
    or
    (v_target_sender = new.recipient_id and v_target_recipient = new.sender_id)
  ) then
    raise exception 'A reply must reference a message from the same conversation'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_direct_message_reply_reference on public.direct_messages;

create trigger guard_direct_message_reply_reference
before insert or update of reply_to_id, sender_id, recipient_id
on public.direct_messages
for each row
execute function public.guard_direct_message_reply_reference();
