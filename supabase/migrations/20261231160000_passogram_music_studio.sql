-- Passogram Music Studio: artist-submitted tracks with explicit rights review.
create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  artist_name text not null check (char_length(artist_name) between 1 and 120),
  duration_seconds integer not null check (duration_seconds between 1 and 3600),
  audio_url text not null check (audio_url ~ '^https://' and char_length(audio_url) <= 2048),
  preview_url text check (preview_url is null or (preview_url ~ '^https://' and char_length(preview_url) <= 2048)),
  artwork_url text check (artwork_url is null or (artwork_url ~ '^https://' and char_length(artwork_url) <= 2048)),
  license_name text not null check (char_length(btrim(license_name)) between 1 and 120),
  license_url text not null check (license_url ~ '^https://' and char_length(license_url) <= 2048),
  rights_confirmation boolean not null default false check (rights_confirmation = true),
  permitted_uses text[] not null default '{}',
  permitted_territories text[] not null default '{}' check (cardinality(permitted_territories) > 0),
  attribution_text text not null check (char_length(btrim(attribution_text)) between 1 and 240),
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  moderation_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint music_tracks_all_formats_check check (
    status <> 'approved' or
    (cardinality(permitted_uses) = 6
      and permitted_uses @> array['thoughts','reels','posts','spotlight','moments','editor']
      and 'worldwide' = any(permitted_territories))
  )
);

create index if not exists music_tracks_approved_created_idx
  on public.music_tracks (created_at desc) where status = 'approved';
create index if not exists music_tracks_artist_idx on public.music_tracks (artist_id, created_at desc);

alter table public.music_tracks enable row level security;

drop policy if exists "Anyone can read approved Passogram music" on public.music_tracks;
drop policy if exists "Members can read approved Passogram music and their own submissions" on public.music_tracks;
create policy "Members can read approved Passogram music and their own submissions"
  on public.music_tracks for select to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and (status = 'approved' or artist_id = auth.uid() or public.is_sticker_moderator()));

drop policy if exists "Artists can submit their own music" on public.music_tracks;
create policy "Artists can submit their own music"
  on public.music_tracks for insert to authenticated
  with check ((select auth.jwt() ->> 'is_anonymous') = 'false' and artist_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);

drop policy if exists "Artists can update their pending submissions" on public.music_tracks;
create policy "Artists can update their pending submissions"
  on public.music_tracks for update to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and artist_id = auth.uid() and status = 'pending')
  with check ((select auth.jwt() ->> 'is_anonymous') = 'false' and artist_id = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);

-- Publishing an attachment always points to a catalogue track. The content
-- surfaces can share this table without duplicating catalogue or licence data.
create table if not exists public.music_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id uuid not null references public.music_tracks(id) on delete restrict,
  content_type text not null check (content_type in ('thoughts','reels','posts','spotlight','moments')),
  content_id uuid not null,
  start_seconds integer not null default 0 check (start_seconds >= 0),
  end_seconds integer not null check (end_seconds > start_seconds),
  music_volume numeric(4,3) not null default 0.8 check (music_volume between 0 and 1),
  created_at timestamptz not null default now()
);

create unique index if not exists music_attachments_content_unique_idx
  on public.music_attachments (content_type, content_id);
create index if not exists music_attachments_user_idx
  on public.music_attachments (user_id, created_at desc);

alter table public.music_attachments enable row level security;

drop policy if exists "Users can read their own music attachments" on public.music_attachments;
drop policy if exists "Members can read music on visible content" on public.music_attachments;
create policy "Members can read music on visible content"
  on public.music_attachments for select to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and (user_id = auth.uid()
    or (
      exists (
        select 1 from public.music_tracks t
        where t.id = track_id and t.status = 'approved'
      )
      and (
        (content_type = 'thoughts' and exists (
          select 1 from public.thoughts t where t.id = content_id
        ))
        or (content_type = 'spotlight' and exists (
          select 1 from public.spotlights s where s.id = content_id
        ))
        or (content_type = 'posts' and exists (
          select 1 from public.media_items m where m.id = content_id and m.content_type = 'Post'
        ))
        or (content_type = 'reels' and exists (
          select 1 from public.media_items m where m.id = content_id and m.content_type = 'Reel'
        ))
        or (content_type = 'moments' and exists (
          select 1 from public.media_items m where m.id = content_id and m.content_type = 'Moments'
        ))
      )
    ))
  );

drop policy if exists "Users can attach approved tracks to their content" on public.music_attachments;
create policy "Users can attach approved tracks to their content"
  on public.music_attachments for insert to authenticated
  with check (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and user_id = auth.uid()
    and exists (
      select 1 from public.music_tracks t
      where t.id = track_id and t.status = 'approved'
        and t.permitted_uses @> array[content_type]
    )
    and end_seconds <= (
      select t.duration_seconds from public.music_tracks t where t.id = track_id
    )
    and (
      (content_type = 'thoughts' and exists (
        select 1 from public.thoughts t where t.id = content_id and t.user_id = auth.uid()
      ))
      or (content_type = 'spotlight' and exists (
        select 1 from public.spotlights s where s.id = content_id and s.owner_id = auth.uid()
      ))
      or (content_type = 'posts' and exists (
        select 1 from public.media_items m where m.id = content_id and m.owner_id = auth.uid() and m.content_type = 'Post'
      ))
      or (content_type = 'reels' and exists (
        select 1 from public.media_items m where m.id = content_id and m.owner_id = auth.uid() and m.content_type = 'Reel'
      ))
      or (content_type = 'moments' and exists (
        select 1 from public.media_items m where m.id = content_id and m.owner_id = auth.uid() and m.content_type = 'Moments'
      ))
    )
  );

drop policy if exists "Users can update their own music attachments" on public.music_attachments;

drop policy if exists "Users can delete their own music attachments" on public.music_attachments;
create policy "Users can delete their own music attachments"
  on public.music_attachments for delete to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and user_id = auth.uid());


-- Reuse the existing Passogram sticker-moderator registry for trusted review actions.
grant select, insert, update on public.music_tracks to authenticated;
grant select, insert, delete on public.music_attachments to authenticated;

drop policy if exists "Passogram admins can moderate music submissions" on public.music_tracks;
create policy "Passogram admins can moderate music submissions"
  on public.music_tracks for update to authenticated
  using (public.is_sticker_moderator())
  with check (public.is_sticker_moderator());

-- Artist uploads stay private while pending. Approved assets are copied by an
-- authorised moderator into the public playback bucket.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('passogram-music-submissions','passogram-music-submissions',false,31457280,
  array['audio/mpeg','audio/mp3','audio/mp4','audio/aac','audio/ogg','audio/opus','audio/wav','audio/x-wav','audio/flac','audio/webm','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('passogram-music-library','passogram-music-library',true,31457280,
  array['audio/mpeg','audio/mp3','audio/mp4','audio/aac','audio/ogg','audio/opus','audio/wav','audio/x-wav','audio/flac','audio/webm','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Artists can upload their own music submissions" on storage.objects;
create policy "Artists can upload their own music submissions"
  on storage.objects for insert to authenticated
  with check ((select auth.jwt() ->> 'is_anonymous') = 'false' and bucket_id='passogram-music-submissions' and split_part(name,'/',1)=(select auth.uid())::text);

drop policy if exists "Artists can read their own music submissions" on storage.objects;
create policy "Artists can read their own music submissions"
  on storage.objects for select to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and bucket_id='passogram-music-submissions' and (
    split_part(name,'/',1)=(select auth.uid())::text or public.is_sticker_moderator()
  ));

drop policy if exists "Artists can delete their own music files" on storage.objects;
create policy "Artists can delete their own music files"
  on storage.objects for delete to authenticated
  using (bucket_id='passogram-music-submissions' and (
    split_part(name,'/',1)=(select auth.uid())::text or public.is_sticker_moderator()
  ));

drop policy if exists "Passogram moderators can publish approved music assets" on storage.objects;
create policy "Passogram moderators can publish approved music assets"
  on storage.objects for insert to authenticated
  with check ((select auth.jwt() ->> 'is_anonymous') = 'false' and bucket_id='passogram-music-library' and public.is_sticker_moderator());

drop policy if exists "Passogram moderators can remove unpublished music assets" on storage.objects;
create policy "Passogram moderators can remove unpublished music assets"
  on storage.objects for delete to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and bucket_id='passogram-music-library' and public.is_sticker_moderator());
