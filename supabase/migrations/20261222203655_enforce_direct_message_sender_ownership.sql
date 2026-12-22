create or replace function public.guard_direct_message_update()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_anonymous boolean := coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true';
begin
  if v_user_id is null or v_is_anonymous then
    raise exception 'A registered account is required to update direct messages'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Direct message identity and participants cannot be changed'
      using errcode = '42501';
  end if;

  if v_user_id = old.sender_id then
    return new;
  elsif v_user_id = old.recipient_id then
    if new.body is distinct from old.body then
      raise exception 'Only the sender can edit a direct message'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'Only direct message participants can update a message'
    using errcode = '42501';
end;
$$;

drop trigger if exists guard_direct_message_update on public.direct_messages;
create trigger guard_direct_message_update
before update on public.direct_messages
for each row execute function public.guard_direct_message_update();

drop policy if exists "Signed-in senders can edit own direct messages" on public.direct_messages;
create policy "Signed-in senders can edit own direct messages"
on public.direct_messages
for update
to authenticated
using (
  (select auth.uid()) = sender_id
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
)
with check (
  (select auth.uid()) = sender_id
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
);

drop policy if exists "Signed-in senders can delete own direct messages" on public.direct_messages;
create policy "Signed-in senders can delete own direct messages"
on public.direct_messages
for delete
to authenticated
using (
  (select auth.uid()) = sender_id
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
);
