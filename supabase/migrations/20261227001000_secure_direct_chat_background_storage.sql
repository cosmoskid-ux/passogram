-- Ensure the shared direct-chat background Storage policies reject anonymous Auth sessions.
drop policy if exists "Chat participants can view shared chat backgrounds" on storage.objects;
create policy "Chat participants can view shared chat backgrounds"
on storage.objects for select to authenticated
using (
  bucket_id = 'passogram-direct-chat-backgrounds'
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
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
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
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
  and (select (auth.jwt() ->> 'is_anonymous')) is distinct from 'true'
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
