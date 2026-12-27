-- Recipients must be able to mark messages they received as read.
-- The existing guard_direct_message_update trigger still prevents recipients
-- from editing message bodies or changing message identity/participants.
drop policy if exists "Signed-in recipients can mark received direct messages read" on public.direct_messages;
create policy "Signed-in recipients can mark received direct messages read"
on public.direct_messages
for update
to authenticated
using (
  (select auth.uid()) = recipient_id
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
)
with check (
  (select auth.uid()) = recipient_id
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
);
