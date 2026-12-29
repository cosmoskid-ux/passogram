-- Store universal appearance preferences on the member profile so they follow
-- the signed-in account across devices. Existing profile RLS policies ensure
-- members can only change their own preference row.
alter table public.profiles
  add column if not exists appearance_preferences jsonb not null default '{}'::jsonb;
