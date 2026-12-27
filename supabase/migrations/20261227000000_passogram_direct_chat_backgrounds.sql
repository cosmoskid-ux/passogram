-- Shared, private Direct Chat backgrounds for both participants.
create table if not exists public.passogram_direct_chat_preferences (
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  background_preset text,
  background_path text,
  updated_at timestamptz not null default now(),
  constraint passogram_direct_chat_preferences_pair_order check (user_a < user_b),
  constraint passogram_direct_chat_preferences_preset check (
    background_preset is null or background_preset in ('midnight','violet','ocean','gold','rose')
  ),
  constraint passogram_direct_chat_preferences_choice check (
    background_preset is null or background_path is null
  ),
  primary key (user_a, user_b)
);

alter table public.passogram_direct_chat_preferences enable row level security;
grant select, insert, update, delete on public.passogram_direct_chat_preferences to authenticated;

drop policy if exists "Chat participants can read shared background preferences" on public.passogram_direct_chat_preferences;
create policy "Chat participants can read shared background preferences"
on public.passogram_direct_chat_preferences for select to authenticated
using (
  (select auth.uid()) is not null
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
  and (select auth.uid()) in (user_a, user_b)
);

drop policy if exists "Chat participants can create shared background preferences" on public.passogram_direct_chat_preferences;
create policy "Chat participants can create shared background preferences"
on public.passogram_direct_chat_preferences for insert to authenticated
with check (
  (select auth.uid()) is not null
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
  and (select auth.uid()) in (user_a, user_b)
);

drop policy if exists "Chat participants can update shared background preferences" on public.passogram_direct_chat_preferences;
create policy "Chat participants can update shared background preferences"
on public.passogram_direct_chat_preferences for update to authenticated
using (
  (select auth.uid()) is not null
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
  and (select auth.uid()) in (user_a, user_b)
)
with check (
  (select auth.uid()) is not null
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
  and (select auth.uid()) in (user_a, user_b)
);

drop policy if exists "Chat participants can delete shared background preferences" on public.passogram_direct_chat_preferences;
create policy "Chat participants can delete shared background preferences"
on public.passogram_direct_chat_preferences for delete to authenticated
using (
  (select auth.uid()) is not null
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
  and (select auth.uid()) in (user_a, user_b)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'passogram-direct-chat-backgrounds',
  'passogram-direct-chat-backgrounds',
  false,
  4194304,
  array['image/jpeg','image/png','image/webp','image/gif']
)
on conflict (id) do update
set public = false, file_size_limit = 4194304,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "Chat participants can view shared chat backgrounds" on storage.objects;
create policy "Chat participants can view shared chat backgrounds"
on storage.objects for select to authenticated
using (
  bucket_id = 'passogram-direct-chat-backgrounds'
  and split_part(name, '/', 1) < split_part(name, '/', 2)
  and split_part(name, '/', 3) <> ''
  and (select auth.uid())::text in (split_part(name, '/', 1), split_part(name, '/', 2))
  and exists (
    select 1 from public.profiles p
    where p.id::text = case
      when (select auth.uid())::text = split_part(name, '/', 1) then split_part(name, '/', 2)
      else split_part(name, '/', 1)
    end
  )
);

drop policy if exists "Chat participants can upload shared chat backgrounds" on storage.objects;
create policy "Chat participants can upload shared chat backgrounds"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'passogram-direct-chat-backgrounds'
  and split_part(name, '/', 1) < split_part(name, '/', 2)
  and split_part(name, '/', 3) <> ''
  and (select auth.uid())::text in (split_part(name, '/', 1), split_part(name, '/', 2))
  and exists (
    select 1 from public.profiles p
    where p.id::text = case
      when (select auth.uid())::text = split_part(name, '/', 1) then split_part(name, '/', 2)
      else split_part(name, '/', 1)
    end
  )
);

drop policy if exists "Chat participants can delete shared chat backgrounds" on storage.objects;
create policy "Chat participants can delete shared chat backgrounds"
on storage.objects for delete to authenticated
using (
  bucket_id = 'passogram-direct-chat-backgrounds'
  and split_part(name, '/', 1) < split_part(name, '/', 2)
  and split_part(name, '/', 3) <> ''
  and (select auth.uid())::text in (split_part(name, '/', 1), split_part(name, '/', 2))
  and exists (
    select 1 from public.profiles p
    where p.id::text = case
      when (select auth.uid())::text = split_part(name, '/', 1) then split_part(name, '/', 2)
      else split_part(name, '/', 1)
    end
  )
);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'passogram_direct_chat_preferences'
     ) then
    execute 'alter publication supabase_realtime add table public.passogram_direct_chat_preferences';
  end if;
end $$;
