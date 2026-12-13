alter table public.media_items
  add column if not exists mux_asset_id text,
  add column if not exists mux_playback_id text,
  add column if not exists processing_status text not null default 'ready',
  add column if not exists processing_error text;

alter table public.spotlight_mux_uploads
  add column if not exists media_item_id uuid references public.media_items(id) on delete cascade;

create unique index if not exists spotlight_mux_uploads_media_item_id_uidx
  on public.spotlight_mux_uploads(media_item_id)
  where media_item_id is not null;
