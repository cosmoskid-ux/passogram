-- Persist sticker placements with each photo-only Quick Snap.
alter table public.snaps
  add column if not exists sticker_overlays jsonb not null default '[]'::jsonb;

alter table public.snaps
  drop constraint if exists snaps_sticker_overlays_check,
  add constraint snaps_sticker_overlays_check
    check (jsonb_typeof(sticker_overlays) = 'array' and jsonb_array_length(sticker_overlays) <= 30);
