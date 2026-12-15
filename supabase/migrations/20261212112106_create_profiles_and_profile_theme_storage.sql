create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  full_name text not null default '',
  bio text not null default '',
  avatar_url text,
  profile_theme_id text not null default 'midnight',
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[a-z0-9._]{3,25}$'),
  constraint profiles_theme_is_free check (profile_theme_id in (
    'midnight','ocean-glass','velvet-dusk','royal-gold','lavender-mist',
    'emerald-whisper','silver-cloud','rosewood','arctic-pearl','quiet-sunset',
    'blue-hour','soft-sand','plum-shadow','sage-garden','moonlit-lake',
    'warm-stone','violet-haze','frosted-blue','copper-dusk','cloud-nine'
  ))
);
create unique index if not exists profiles_username_lower_unique on public.profiles (lower(username));
alter table public.profiles enable row level security;
grant select, insert, update on public.profiles to authenticated;
drop policy if exists "Profiles are publicly viewable" on public.profiles;
create policy "Profiles are publicly viewable" on public.profiles
  for select to authenticated using (true);
drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 5242880, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif'];

drop policy if exists "Profile avatars are publicly readable" on storage.objects;
create policy "Profile avatars are publicly readable" on storage.objects
  for select to public using (bucket_id = 'profile-avatars');
drop policy if exists "Users upload their own profile avatars" on storage.objects;
create policy "Users upload their own profile avatars" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Users update their own profile avatars" on storage.objects;
create policy "Users update their own profile avatars" on storage.objects
  for update to authenticated using (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  ) with check (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Users delete their own profile avatars" on storage.objects;
create policy "Users delete their own profile avatars" on storage.objects
  for delete to authenticated using (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
