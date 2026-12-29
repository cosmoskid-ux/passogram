-- Quick Snaps creative styles and privacy-safe unique viewer counts.
alter table public.snaps add column if not exists theme_id text not null default 'adaptive', add column if not exists background_colors text[] not null default array[]::text[];
alter table public.snaps drop constraint if exists snaps_theme_id_check, add constraint snaps_theme_id_check check (theme_id in ('adaptive','dreamscape','golden-hour','neon-flow','petal-bloom','cinematic','warm','cool','monochrome')), drop constraint if exists snaps_background_colors_check, add constraint snaps_background_colors_check check (cardinality(background_colors) <= 4);
create table if not exists public.snap_views (snap_id uuid not null references public.snaps(id) on delete cascade, viewer_id uuid not null references public.profiles(id) on delete cascade, viewed_at timestamptz not null default now(), primary key (snap_id,viewer_id));
create index if not exists snap_views_by_snap_idx on public.snap_views (snap_id);
alter table public.snap_views enable row level security;
revoke all on table public.snap_views from anon, authenticated;
grant select, insert on table public.snap_views to authenticated;
drop policy if exists "Snap owners can view their Snap viewer counts" on public.snap_views;
create policy "Snap owners can view their Snap viewer counts" on public.snap_views for select to authenticated using (exists (select 1 from public.snaps s where s.id=snap_id and s.owner_id=(select auth.uid())));
drop policy if exists "Members record one view of permitted active Snaps" on public.snap_views;
create policy "Members record one view of permitted active Snaps" on public.snap_views for insert to authenticated with check (viewer_id=(select auth.uid()) and exists (select 1 from public.snaps s where s.id=snap_id and s.owner_id<>(select auth.uid()) and s.expires_at>now() and can_view_profile_content(s.owner_id)));
