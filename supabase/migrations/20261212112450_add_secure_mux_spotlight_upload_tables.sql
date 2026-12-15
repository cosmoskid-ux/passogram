create table public.spotlight_mux_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  mux_upload_id text not null unique,
  mux_asset_id text unique,
  mux_playback_id text,
  status text not null default 'waiting'
    check (status in ('waiting','asset_created','ready','errored','cancelled','timed_out')),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index spotlight_mux_uploads_owner_created_idx
  on public.spotlight_mux_uploads(owner_id, created_at desc);
alter table public.spotlight_mux_uploads enable row level security;
revoke all on public.spotlight_mux_uploads from anon, authenticated;
grant all on public.spotlight_mux_uploads to service_role;

create table public.spotlight_mux_assets (
  spotlight_id uuid primary key references public.spotlights(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  mux_asset_id text not null unique,
  mux_playback_id text not null,
  status text not null default 'ready' check (status in ('ready','errored')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.spotlight_mux_assets enable row level security;
grant select on public.spotlight_mux_assets to authenticated;
grant all on public.spotlight_mux_assets to service_role;
create policy "Viewers can read active Spotlight playback metadata"
  on public.spotlight_mux_assets for select to authenticated
  using (
    exists (
      select 1 from public.spotlights s
      where s.id = spotlight_mux_assets.spotlight_id
        and (s.expires_at > now() or s.owner_id = (select auth.uid()))
    )
  );