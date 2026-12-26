-- Allow the caller to subscribe to the recipient's private invite topic
-- only while that caller has a live ringing session for that exact recipient.
-- This is required because Realtime evaluates SELECT authorization when the
-- caller joins the private user:<callee_id> channel before publishing the invite.
drop policy if exists "callers can receive their outgoing call invite channel" on realtime.messages;

create policy "callers can receive their outgoing call invite channel"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and realtime.topic() like 'user:%'
  and exists (
    select 1
    from public.call_sessions s
    where s.caller_id = (select auth.uid())
      and s.callee_id::text = substring(realtime.topic() from 6)
      and s.status = 'ringing'
      and s.expires_at > now()
  )
);
