-- Passogram Music Studio: artist-submitted tracks with explicit rights review.
create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  artist_name text not null check (char_length(artist_name) between 1 and 120),
  duration_seconds integer not null check (duration_seconds between 1 and 3600),
  audio_url text not null check (audio_url ~ '^https://'),
  preview_url text check (preview_url is null or preview_url ~ '^https://'),
  artwork_url text check (artwork_url is null or artwork_url ~ '^https://'),
  license_name text not null,
  license_url text not null check (license_url ~ '^https://'),
  rights_confirmation boolean not null default false check (rights_confirmation = true),
  permitted_uses text[] not null default '{}',
  permitted_territories text[] not null default '{}',
  attribution_text text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  moderation_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint music_tracks_all_formats_check check (
    status <> 'approved' or
    (cardinality(permitted_uses) = 6
      and permitted_uses @> array['thoughts','reels','posts','spotlight','moments','editor'])
  )
);

create index if not exists music_tracks_approved_created_idx
  on public.music_tracks (created_at desc) where status = 'approved';
create index if not exists music_tracks_artist_idx on public.music_tracks (artist_id, created_at desc);

alter table public.music_tracks enable row level security;

drop policy if exists "Anyone can read approved Passogram music" on public.music_tracks;
create policy "Anyone can read approved Passogram music"
  on public.music_tracks for select
  using (status = 'approved' or artist_id = auth.uid());

drop policy if exists "Artists can submit their own music" on public.music_tracks;
create policy "Artists can submit their own music"
  on public.music_tracks for insert to authenticated
  with check (artist_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);

drop policy if exists "Artists can update their pending submissions" on public.music_tracks;
create policy "Artists can update their pending submissions"
  on public.music_tracks for update to authenticated
  using (artist_id = auth.uid() and status = 'pending')
  with check (artist_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);

-- Publishing an attachment always points to a catalogue track. The content
-- surfaces can share this table without duplicating catalogue or licence data.
create table if not exists public.music_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id uuid not null references public.music_tracks(id) on delete restrict,
  content_type text not null check (content_type in ('thoughts','reels','posts','spotlight','moments','editor')),
  content_id uuid,
  start_seconds integer not null default 0 check (start_seconds >= 0),
  end_seconds integer not null check (end_seconds > start_seconds),
  music_volume numeric(4,3) not null default 0.8 check (music_volume between 0 and 1),
  created_at timestamptz not null default now()
);

create index if not exists music_attachments_content_idx
  on public.music_attachments (content_type, content_id);
create index if not exists music_attachments_user_idx
  on public.music_attachments (user_id, created_at desc);

alter table public.music_attachments enable row level security;

drop policy if exists "Users can read their own music attachments" on public.music_attachments;
create policy "Users can read their own music attachments"
  on public.music_attachments for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can attach approved tracks to their content" on public.music_attachments;
create policy "Users can attach approved tracks to their content"
  on public.music_attachments for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.music_tracks t
      where t.id = track_id and t.status = 'approved'
        and cardinality(t.permitted_uses) = 6
        and t.permitted_uses @> array['thoughts','reels','posts','spotlight','moments','editor']
    )
    and end_seconds <= (
      select t.duration_seconds from public.music_tracks t where t.id = track_id
    )
  );

drop policy if exists "Users can update their own music attachments" on public.music_attachments;
create policy "Users can update their own music attachments"
  on public.music_attachments for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete their own music attachments" on public.music_attachments;
create policy "Users can delete their own music attachments"
  on public.music_attachments for delete to authenticated
  using (user_id = auth.uid());
