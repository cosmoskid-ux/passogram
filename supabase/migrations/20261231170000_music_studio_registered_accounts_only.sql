-- Music Studio hardening: anonymous auth sessions must not upload, submit,
-- attach or read music records. Supabase anonymous users have role=authenticated,
-- so policies must explicitly inspect the signed JWT claim.
drop policy if exists "Members can read approved Passogram music and their own submissions" on public.music_tracks;
create policy "Members can read approved Passogram music and their own submissions"
  on public.music_tracks for select to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and (status = 'approved' or artist_id = auth.uid() or public.is_sticker_moderator())
  );

drop policy if exists "Artists can submit their own music" on public.music_tracks;
create policy "Artists can submit their own music"
  on public.music_tracks for insert to authenticated
  with check (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and artist_id = auth.uid() and status = 'pending'
    and reviewed_by is null and reviewed_at is null
  );

drop policy if exists "Artists can update their pending submissions" on public.music_tracks;
create policy "Artists can update their pending submissions"
  on public.music_tracks for update to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and artist_id = auth.uid() and status = 'pending'
  )
  with check (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and artist_id = auth.uid() and status = 'pending'
    and reviewed_by is null and reviewed_at is null
  );

drop policy if exists "Members can read music on visible content" on public.music_attachments;
create policy "Members can read music on visible content"
  on public.music_attachments for select to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and (
      user_id = auth.uid()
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
      )
    )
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

drop policy if exists "Users can delete their own music attachments" on public.music_attachments;
create policy "Users can delete their own music attachments"
  on public.music_attachments for delete to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and user_id = auth.uid());

drop policy if exists "Passogram admins can moderate music submissions" on public.music_tracks;
create policy "Passogram admins can moderate music submissions"
  on public.music_tracks for update to authenticated
  using ((select auth.jwt() ->> 'is_anonymous') = 'false' and public.is_sticker_moderator())
  with check ((select auth.jwt() ->> 'is_anonymous') = 'false' and public.is_sticker_moderator());

drop policy if exists "Artists can upload their own music submissions" on storage.objects;
create policy "Artists can upload their own music submissions"
  on storage.objects for insert to authenticated
  with check (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and bucket_id='passogram-music-submissions'
    and split_part(name,'/',1)=(select auth.uid())::text
  );

drop policy if exists "Artists can read their own music submissions" on storage.objects;
create policy "Artists can read their own music submissions"
  on storage.objects for select to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and bucket_id='passogram-music-submissions'
    and (split_part(name,'/',1)=(select auth.uid())::text or public.is_sticker_moderator())
  );

drop policy if exists "Artists can delete their own music files" on storage.objects;
create policy "Artists can delete their own music files"
  on storage.objects for delete to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and bucket_id='passogram-music-submissions'
    and (split_part(name,'/',1)=(select auth.uid())::text or public.is_sticker_moderator())
  );

drop policy if exists "Passogram moderators can publish approved music assets" on storage.objects;
create policy "Passogram moderators can publish approved music assets"
  on storage.objects for insert to authenticated
  with check (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and bucket_id='passogram-music-library'
    and public.is_sticker_moderator()
  );

drop policy if exists "Passogram moderators can remove unpublished music assets" on storage.objects;
create policy "Passogram moderators can remove unpublished music assets"
  on storage.objects for delete to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') = 'false'
    and bucket_id='passogram-music-library'
    and public.is_sticker_moderator()
  );
