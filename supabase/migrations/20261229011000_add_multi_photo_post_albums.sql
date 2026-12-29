alter table public.media_items
  add column if not exists post_album_id uuid,
  add column if not exists post_album_position integer not null default 0;
create index if not exists media_items_post_album_position_idx
  on public.media_items (post_album_id, post_album_position)
  where post_album_id is not null;
