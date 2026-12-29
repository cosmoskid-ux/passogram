-- Passogram Snaps: photo-only posts with a fixed 24-hour lifetime.
create table if not exists public.snaps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  media_path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint snaps_expire_within_24_hours check (expires_at > created_at and expires_at <= created_at + interval '24 hours')
);
create index if not exists snaps_active_by_owner_created_idx
  on public.snaps (owner_id, created_at desc);

create table if not exists public.snap_likes (
  snap_id uuid not null references public.snaps(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (snap_id, user_id)
);
create table if not exists public.snap_replies (
  id uuid primary key default gen_random_uuid(),
  snap_id uuid not null references public.snaps(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists snap_replies_by_snap_created_idx on public.snap_replies (snap_id, created_at);

alter table public.snaps enable row level security;
alter table public.snap_likes enable row level security;
alter table public.snap_replies enable row level security;

drop policy if exists "Active Snaps are visible to permitted profile viewers" on public.snaps;
create policy "Active Snaps are visible to permitted profile viewers"
  on public.snaps for select to authenticated
  using (expires_at > now() and can_view_profile_content(owner_id));
drop policy if exists "Owners can inspect their own expired Snaps" on public.snaps;
create policy "Owners can inspect their own expired Snaps"
  on public.snaps for select to authenticated
  using (owner_id = auth.uid());
drop policy if exists "Members create their own photo Snaps" on public.snaps;
create policy "Members create their own photo Snaps"
  on public.snaps for insert to authenticated
  with check (
    owner_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '24 hours'
  );
drop policy if exists "Members delete their own Snaps" on public.snaps;
create policy "Members delete their own Snaps"
  on public.snaps for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "Permitted viewers read active Snap likes" on public.snap_likes;
create policy "Permitted viewers read active Snap likes"
  on public.snap_likes for select to authenticated
  using (exists (select 1 from public.snaps s where s.id = snap_id and s.expires_at > now() and can_view_profile_content(s.owner_id)));
drop policy if exists "Members like active Snaps as themselves" on public.snap_likes;
create policy "Members like active Snaps as themselves"
  on public.snap_likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.snaps s where s.id = snap_id and s.expires_at > now() and can_view_profile_content(s.owner_id)));
drop policy if exists "Members remove their own Snap likes" on public.snap_likes;
create policy "Members remove their own Snap likes"
  on public.snap_likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Snap participants read replies" on public.snap_replies;
create policy "Snap participants read replies"
  on public.snap_replies for select to authenticated
  using (sender_id = auth.uid() or owner_id = auth.uid());
drop policy if exists "Members reply to active Snaps" on public.snap_replies;
create policy "Members reply to active Snaps"
  on public.snap_replies for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_id <> owner_id
    and exists (select 1 from public.snaps s where s.id = snap_id and s.owner_id = owner_id and s.expires_at > now() and can_view_profile_content(s.owner_id))
  );

drop policy if exists "Viewers can read active Snap photo objects" on storage.objects;
create policy "Viewers can read active Snap photo objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'passogram-media'
    and exists (
      select 1 from public.snaps s
      where s.media_path = storage.objects.name
        and s.expires_at > now()
        and can_view_profile_content(s.owner_id)
    )
  );
