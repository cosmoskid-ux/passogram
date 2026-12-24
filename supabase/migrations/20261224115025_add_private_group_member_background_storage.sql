insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'passogram-group-member-backgrounds',
  'passogram-group-member-backgrounds',
  false,
  4194304,
  array['image/jpeg','image/png','image/webp','image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Members can read only their own group background files"
on storage.objects
for select to authenticated
using (
  bucket_id = 'passogram-group-member-backgrounds'
  and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select private.is_passogram_group_member(split_part(name, '/', 1)::uuid, (select auth.uid())))
);

create policy "Members can upload only their own group background files"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'passogram-group-member-backgrounds'
  and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select private.is_passogram_group_member(split_part(name, '/', 1)::uuid, (select auth.uid())))
);

create policy "Members can delete only their own group background files"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'passogram-group-member-backgrounds'
  and split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select private.is_passogram_group_member(split_part(name, '/', 1)::uuid, (select auth.uid())))
);
