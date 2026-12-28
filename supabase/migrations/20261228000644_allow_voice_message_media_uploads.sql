-- Allow the existing private-chat media bucket to store supported voice-note formats.
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct mime_type order by mime_type)
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array[
    'audio/aac',
    'audio/mp4',
    'audio/mpeg',
    'audio/ogg',
    'audio/webm'
  ]) as mime_type
)
where id = 'passogram-media';
