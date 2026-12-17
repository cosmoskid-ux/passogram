alter table public.profiles
  add column if not exists profile_cover_url text;

comment on column public.profiles.profile_cover_url is
  'Public URL for the owner profile header cover image; never used as the global app wallpaper.';
