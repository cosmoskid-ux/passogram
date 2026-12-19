-- Shared queue foundation for Passogram Engine.
-- Additive only: this migration is not applied to the live project by this commit.
-- Existing Mux fields and the legacy Spotlight queue are intentionally preserved.

alter table public.media_items
  add column if not exists playback_variants jsonb not null default '{}'::jsonb;

-- The Engine stores HLS playlists and MPEG-TS segments in the same private
-- media buckets as their source uploads. Allow those generated object types.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(allowed_mime_types || array[
    'application/vnd.apple.mpegurl',
    'video/mp2t'
  ]::text[]) as allowed(mime_type)
  order by mime_type
)
where id = 'passogram-media';

-- Engine-generated playlists and segments must not be writable by normal clients.
-- The existing owner-folder policies would otherwise let a user replace files
-- under their own /engine/ path, changing what other viewers receive.
drop policy if exists "Members upload their own Passogram media" on storage.objects;
create policy "Members upload their own Passogram media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'passogram-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

drop policy if exists "Members update their own Passogram media" on storage.objects;
create policy "Members update their own Passogram media"
on storage.objects for update to authenticated
using (
  bucket_id = 'passogram-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
)
with check (
  bucket_id = 'passogram-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

drop policy if exists "Members delete their own Passogram media" on storage.objects;
create policy "Members delete their own Passogram media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'passogram-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

drop policy if exists "Users upload their own spotlight media" on storage.objects;
create policy "Users upload their own spotlight media"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'spotlight-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

drop policy if exists "Users update their own spotlight media" on storage.objects;
create policy "Users update their own spotlight media"
on storage.objects for update to authenticated
using (
  bucket_id = 'spotlight-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
)
with check (
  bucket_id = 'spotlight-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

drop policy if exists "Users delete their own spotlight media" on storage.objects;
create policy "Users delete their own spotlight media"
on storage.objects for delete to authenticated
using (
  bucket_id = 'spotlight-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and coalesce((storage.foldername(name))[2], '') <> 'engine'
);

create table if not exists public.passogram_video_jobs (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('media_item', 'spotlight')),
  target_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_bucket text not null check (source_bucket in ('passogram-media', 'spotlight-media')),
  source_path text not null check (length(source_path) between 1 and 1024),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  progress integer not null default 0 check (progress between 0 and 100),
  attempts integer not null default 0 check (attempts between 0 and 5),
  max_attempts integer not null default 5 check (max_attempts between 1 and 5),
  claim_token uuid,
  lease_expires_at timestamptz,
  last_heartbeat_at timestamptz,
  error_message text check (error_message is null or length(error_message) <= 1000),
  playback_variants jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_type, target_id),
  check (
    (target_type = 'media_item' and source_bucket = 'passogram-media')
    or
    (target_type = 'spotlight' and source_bucket = 'spotlight-media')
  ),
  check (
    (status = 'processing' and claim_token is not null and lease_expires_at is not null)
    or
    (status <> 'processing' and claim_token is null and lease_expires_at is null)
  )
);

create index if not exists passogram_video_jobs_claim_idx
  on public.passogram_video_jobs(status, lease_expires_at, created_at);

alter table public.passogram_video_jobs enable row level security;
revoke all on public.passogram_video_jobs from anon, authenticated;
grant all on public.passogram_video_jobs to service_role;

-- Clients may enqueue only their own already-uploaded video record.
-- The bucket is fixed by target type and the source path must match the row.
create or replace function public.enqueue_passogram_video_job(
  p_target_type text,
  p_target_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_path text;
  v_is_video boolean := false;
  v_bucket text;
  v_job_id uuid;
begin
  if p_target_type = 'media_item' then
    select owner_id, media_path, lower(coalesce(media_mime_type, '')) like 'video/%'
      into v_owner, v_path, v_is_video
    from public.media_items
    where id = p_target_id;
    v_bucket := 'passogram-media';
  elsif p_target_type = 'spotlight' then
    select owner_id, media_path, lower(coalesce(media_type, '')) like 'video/%'
      into v_owner, v_path, v_is_video
    from public.spotlights
    where id = p_target_id;
    v_bucket := 'spotlight-media';
  else
    raise exception 'Unsupported video target type';
  end if;

  if v_owner is null or v_path is null then
    raise exception 'Video record not found';
  end if;
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and auth.uid() is distinct from v_owner then
    raise exception 'Not allowed to enqueue another user''s video';
  end if;
  if not v_is_video or v_path like 'mux://%' then
    raise exception 'Only uploaded Supabase Storage videos can be queued';
  end if;

  insert into public.passogram_video_jobs (
    target_type, target_id, owner_id, source_bucket, source_path
  ) values (
    p_target_type, p_target_id, v_owner, v_bucket, v_path
  )
  on conflict (target_type, target_id) do update
    set source_bucket = excluded.source_bucket,
        source_path = excluded.source_path,
        status = 'queued',
        progress = 0,
        attempts = 0,
        claim_token = null,
        lease_expires_at = null,
        last_heartbeat_at = null,
        error_message = null,
        playback_variants = '{}'::jsonb,
        updated_at = now()
    where public.passogram_video_jobs.status in ('failed', 'completed')
  returning id into v_job_id;

  if v_job_id is null then
    select id into v_job_id
    from public.passogram_video_jobs
    where target_type = p_target_type and target_id = p_target_id;
  end if;

  if p_target_type = 'media_item' then
    update public.media_items
      set processing_status = 'processing', processing_error = null
      where id = p_target_id and owner_id = v_owner;
  else
    update public.spotlights
      set processing_status = 'processing', processing_error = null
      where id = p_target_id and owner_id = v_owner;
  end if;

  return v_job_id;
end;
$$;

revoke all on function public.enqueue_passogram_video_job(text, uuid) from public, anon;
grant execute on function public.enqueue_passogram_video_job(text, uuid) to authenticated, service_role;

-- Atomically claim one queued or lease-expired job. Expired jobs at their retry
-- limit are marked failed and the matching content row is updated as well.
create or replace function public.claim_passogram_video_job()
returns setof public.passogram_video_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.passogram_video_jobs%rowtype;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  for v_job in
    select * from public.passogram_video_jobs
    where status = 'processing'
      and lease_expires_at < now()
      and attempts >= max_attempts
    for update skip locked
  loop
    update public.passogram_video_jobs
      set status = 'failed', claim_token = null, lease_expires_at = null,
          error_message = 'Processing lease expired after the retry limit.',
          updated_at = now()
      where id = v_job.id;

    if v_job.target_type = 'media_item' then
      update public.media_items set processing_status = 'failed',
        processing_error = 'Video processing could not be completed. Please try again.'
      where id = v_job.target_id and owner_id = v_job.owner_id;
    else
      update public.spotlights set processing_status = 'failed',
        processing_error = 'Video processing could not be completed. Please try again.'
      where id = v_job.target_id and owner_id = v_job.owner_id;
    end if;
  end loop;

  return query
  with candidate as (
    select id
    from public.passogram_video_jobs
    where attempts < max_attempts
      and (
        status = 'queued'
        or (status = 'processing' and lease_expires_at < now())
      )
    order by created_at
    for update skip locked
    limit 1
  )
  update public.passogram_video_jobs j
    set status = 'processing',
        attempts = j.attempts + 1,
        progress = greatest(j.progress, 1),
        claim_token = gen_random_uuid(),
        lease_expires_at = now() + interval '5 minutes',
        last_heartbeat_at = now(),
        updated_at = now()
  from candidate c
  where j.id = c.id
  returning j.*;
end;
$$;

create or replace function public.heartbeat_passogram_video_job(p_job_id uuid, p_claim_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  update public.passogram_video_jobs
    set lease_expires_at = now() + interval '5 minutes',
        last_heartbeat_at = now(),
        updated_at = now()
    where id = p_job_id and status = 'processing' and claim_token = p_claim_token;
  return found;
end;
$$;

create or replace function public.complete_passogram_video_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_playback_variants jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.passogram_video_jobs%rowtype;
  v_updated_rows integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if jsonb_typeof(p_playback_variants) <> 'object'
     or not (p_playback_variants ? 'hls_path') then
    raise exception 'Invalid playback metadata';
  end if;

  select * into v_job from public.passogram_video_jobs
    where id = p_job_id and status = 'processing' and claim_token = p_claim_token
    for update;
  if not found then return false; end if;

  if v_job.target_type = 'media_item' then
    update public.media_items set processing_status = 'ready',
      processing_error = null, playback_variants = p_playback_variants
    where id = v_job.target_id and owner_id = v_job.owner_id;
    get diagnostics v_updated_rows = row_count;
    if v_updated_rows <> 1 then
      raise exception 'Target media record no longer available at completion';
    end if;
  else
    update public.spotlights set processing_status = 'ready',
      processing_error = null, playback_variants = p_playback_variants
    where id = v_job.target_id and owner_id = v_job.owner_id
      and expires_at > now();
    get diagnostics v_updated_rows = row_count;
    if v_updated_rows <> 1 then
      raise exception 'Spotlight expired or unavailable before completion';
    end if;
  end if;

  update public.passogram_video_jobs set status = 'completed',
    progress = 100, playback_variants = p_playback_variants,
    claim_token = null, lease_expires_at = null,
    error_message = null, updated_at = now()
  where id = p_job_id;

  return true;
end;
$$;

create or replace function public.fail_passogram_video_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_message text,
  p_retryable boolean default true
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.passogram_video_jobs%rowtype;
  v_next_status text;
  v_message text := left(coalesce(p_error_message, 'Video processing failed.'), 1000);
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into v_job from public.passogram_video_jobs
    where id = p_job_id and status = 'processing' and claim_token = p_claim_token
    for update;
  if not found then return 'lease_lost'; end if;

  v_next_status := case
    when p_retryable and v_job.attempts < v_job.max_attempts then 'queued'
    else 'failed'
  end;

  update public.passogram_video_jobs set status = v_next_status,
    claim_token = null, lease_expires_at = null,
    error_message = v_message, updated_at = now()
  where id = p_job_id;

  if v_next_status = 'failed' then
    if v_job.target_type = 'media_item' then
      update public.media_items set processing_status = 'failed',
        processing_error = 'Video processing could not be completed. Please try again.'
      where id = v_job.target_id and owner_id = v_job.owner_id;
    else
      update public.spotlights set processing_status = 'failed',
        processing_error = 'Video processing could not be completed. Please try again.'
      where id = v_job.target_id and owner_id = v_job.owner_id;
    end if;
  end if;

  return v_next_status;
end;
$$;

revoke all on function public.claim_passogram_video_job() from public, anon, authenticated;
revoke all on function public.heartbeat_passogram_video_job(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_passogram_video_job(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fail_passogram_video_job(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_passogram_video_job() to service_role;
grant execute on function public.heartbeat_passogram_video_job(uuid, uuid) to service_role;
grant execute on function public.complete_passogram_video_job(uuid, uuid, jsonb) to service_role;
grant execute on function public.fail_passogram_video_job(uuid, uuid, text, boolean) to service_role;

comment on table public.passogram_video_jobs is
  'Private shared queue for Passogram Engine video processing across media_items and spotlights.';
