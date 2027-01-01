-- Allow clearer, higher-resolution profile photos while keeping uploads bounded.
-- The client accepts originals up to 30 MB and adaptively prepares them to fit this 8 MB bucket.
update storage.buckets
set file_size_limit = 8388608,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif']
where id = 'profile-avatars';
