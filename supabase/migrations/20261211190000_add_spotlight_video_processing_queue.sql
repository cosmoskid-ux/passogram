-- Queue video Spotlights for adaptive playback preparation.
alter table public.spotlights
  add column if not exists processing_status text not null default 'ready',
  add column if not exists playback_variants jsonb not null default '{}'::jsonb,
  add column if not exists processing_error text;

alter table public.spotlights
  drop constraint if exists spotlights_processing_status_check;
alter table public.spotlights
  add constraint spotlights_processing_status_check
  check (processing_status in ('processing','ready','failed'));

create table if not exists public.spotlight_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  spotlight_id uuid not null unique references public.spotlights(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_path text not null,
  status text not null default 'queued'
    check (status in ('queued','processing','completed','failed')),
  progress integer not null default 0 check (progress between 0 and 100),
  attempts integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.spotlight_processing_jobs enable row level security;
revoke all on public.spotlight_processing_jobs from anon, authenticated;
grant select on public.spotlight_processing_jobs to authenticated;

drop policy if exists "Users can view their own Spotlight processing status" on public.spotlight_processing_jobs;
create policy "Users can view their own Spotlight processing status"
  on public.spotlight_processing_jobs for select to authenticated
  using ((select auth.uid()) = owner_id);

create index if not exists spotlight_processing_jobs_status_created_idx
  on public.spotlight_processing_jobs(status, created_at);

create or replace function public.enqueue_spotlight_video_processing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.media_type, '')) like 'video/%' then
    new.processing_status := 'processing';
    insert into public.spotlight_processing_jobs (spotlight_id, owner_id, source_path)
    values (new.id, new.owner_id, new.media_path)
    on conflict (spotlight_id) do nothing;
  else
    new.processing_status := 'ready';
  end if;
  return new;
end;
$$;

drop trigger if exists enqueue_spotlight_video_processing on public.spotlights;
create trigger enqueue_spotlight_video_processing
  before insert on public.spotlights
  for each row execute function public.enqueue_spotlight_video_processing();

comment on table public.spotlight_processing_jobs is
  'Private queue for generating adaptive playback renditions for video Spotlights.';
