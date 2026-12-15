-- Link a pending Mux direct upload to the Spotlight row after publishing.
alter table public.spotlight_mux_uploads
  add column if not exists spotlight_id uuid unique
  references public.spotlights(id) on delete cascade;

create index if not exists spotlight_mux_uploads_spotlight_id_idx
  on public.spotlight_mux_uploads(spotlight_id);

-- Upload records remain service-role-only. Users can read only active playback
-- metadata through the existing spotlight_mux_assets RLS policy.
