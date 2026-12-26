-- Per-account push notification preferences and per-device FCM registrations.
create table if not exists public.push_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  paused boolean not null default false,
  messages boolean not null default true,
  likes boolean not null default true,
  comments boolean not null default true,
  follows boolean not null default true,
  mentions boolean not null default true,
  groups boolean not null default true,
  announcements boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.push_notification_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fcm_token text not null unique,
  platform text not null default 'web',
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_notification_devices_user_idx
  on public.push_notification_devices (user_id);

alter table public.push_notification_preferences enable row level security;
alter table public.push_notification_devices enable row level security;

drop policy if exists "Members manage their own push preferences" on public.push_notification_preferences;
create policy "Members manage their own push preferences"
  on public.push_notification_preferences for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Members manage their own push devices" on public.push_notification_devices;
create policy "Members manage their own push devices"
  on public.push_notification_devices for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.push_notification_preferences to authenticated;
grant select, insert, update, delete on public.push_notification_devices to authenticated;

create or replace function public.set_push_notification_updated_at()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists push_notification_preferences_updated_at on public.push_notification_preferences;
create trigger push_notification_preferences_updated_at
before update on public.push_notification_preferences
for each row execute function public.set_push_notification_updated_at();

drop trigger if exists push_notification_devices_updated_at on public.push_notification_devices;
create trigger push_notification_devices_updated_at
before update on public.push_notification_devices
for each row execute function public.set_push_notification_updated_at();
