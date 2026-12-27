-- Allow both members of a direct conversation to read its private media objects.
-- Object paths are <sender_id>/<recipient_id>/<random-file> and uploads remain owner-scoped.
drop policy if exists "Conversation members read Passogram direct media" on storage.objects;
create policy "Conversation members read Passogram direct media"
on storage.objects for select to authenticated
using (
  bucket_id = 'passogram-media'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (storage.foldername(name))[2] = (select auth.uid())::text
  )
);
