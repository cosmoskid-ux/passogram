-- Secure server-side delivery queue for Firebase push notifications.
create table if not exists public.push_notification_deliveries (
  event_key text primary key,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('messages','likes','comments','follows','mentions','groups','announcements')),
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  delivered_devices integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.push_notification_deliveries enable row level security;
revoke all on table public.push_notification_deliveries from anon, authenticated;
grant all on table public.push_notification_deliveries to service_role;

create or replace function private.enqueue_passogram_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://pghvjyxjamcybnsokfmj.supabase.co/functions/v1/passogram-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_0Inhuii6EtHS0QSqUIpHHw_ok-dG7FU'
    ),
    body := jsonb_build_object(
      'table', tg_table_name,
      'id', to_jsonb(new)->>'id'
    ),
    timeout_milliseconds := 5000
  );
  return new;
exception
  when others then
    raise warning 'Passogram push enqueue failed for table %: %', tg_table_name, sqlerrm;
    return new;
end;
$$;

revoke all on function private.enqueue_passogram_push() from public, anon, authenticated;

drop trigger if exists enqueue_push_for_notifications on public.notifications;
create trigger enqueue_push_for_notifications
after insert on public.notifications
for each row execute function private.enqueue_passogram_push();

drop trigger if exists enqueue_push_for_direct_messages on public.direct_messages;
create trigger enqueue_push_for_direct_messages
after insert on public.direct_messages
for each row execute function private.enqueue_passogram_push();

drop trigger if exists enqueue_push_for_group_messages on public.passogram_group_messages;
create trigger enqueue_push_for_group_messages
after insert on public.passogram_group_messages
for each row execute function private.enqueue_passogram_push();

create index if not exists push_notification_deliveries_created_idx
  on public.push_notification_deliveries (created_at desc);
