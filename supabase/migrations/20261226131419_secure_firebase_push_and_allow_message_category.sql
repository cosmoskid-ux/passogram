-- Add a private shared-secret gate for database-triggered push requests.
-- The Edge Function also checks the public API key; this random value prevents
-- callers who only know the public key from invoking arbitrary push events.
create table if not exists public.passogram_push_config (
  singleton boolean primary key default true check (singleton),
  shared_secret text not null
);

alter table public.passogram_push_config enable row level security;
revoke all on table public.passogram_push_config from public, anon, authenticated;
grant select on table public.passogram_push_config to service_role;

insert into public.passogram_push_config (singleton, shared_secret)
values (
  true,
  gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text
)
on conflict (singleton) do nothing;

alter table public.push_notification_deliveries
  drop constraint if exists push_notification_deliveries_category_check;
alter table public.push_notification_deliveries
  add constraint push_notification_deliveries_category_check
  check (category in ('messages','likes','comments','follows','mentions','groups','announcements'));

create or replace function private.enqueue_passogram_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  push_secret text;
begin
  select shared_secret into push_secret
  from public.passogram_push_config
  where singleton = true;

  if push_secret is null then
    raise warning 'Passogram push secret is not configured.';
    return new;
  end if;

  perform net.http_post(
    url := 'https://pghvjyxjamcybnsokfmj.supabase.co/functions/v1/passogram-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_0Inhuii6EtHS0QSqUIpHHw_ok-dG7FU',
      'x-passogram-push-secret', push_secret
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
