# Passogram Engine integration foundation

The Engine is an isolated Cloud Run worker. This branch is based on `feature/editor-foundation`; the existing Mux upload and playback code remains in place and has not been rewritten.

## Shared worker

The worker now claims jobs from `public.passogram_video_jobs` using the database claim RPC. It supports both target types:

- `media_item`: Posts, Reels and Moments, source bucket `passogram-media`
- `spotlight`: Spotlights, source bucket `spotlight-media`

It validates source and target types, downloads through a short-lived signed source URL, checks file size and duration, runs FFprobe and FFmpeg, uploads HLS renditions, and completes/fails through lease-token-checked RPCs.

## Verified limits

Both existing private buckets currently have a 100 MiB object upload limit. The worker default is therefore 100 MiB and it refuses a larger configured input limit. The 10-minute duration default is a provisional processing guardrail, not a user-facing product promise.

## Queue migration

`supabase/migrations/20261219180000_add_shared_passogram_video_queue.sql` adds:

- A shared queue for media items and Spotlights
- Atomic job claims with `FOR UPDATE SKIP LOCKED`
- Five-minute renewable leases
- A five-attempt bound
- Heartbeat, completion and failure RPCs
- A client enqueue RPC that verifies the authenticated owner, video MIME type, storage path and target bucket

The migration is committed to this branch only. It has not been applied to Supabase.

## Playback is not ready for cutover

The worker stores stable HLS object paths in `playback_variants`; it does not store expiring signed URLs. This is intentional. A signed master playlist alone does not authorize its relative child playlists and segments, and permanent signed URLs would expire.

A trusted playback endpoint still needs to check the viewer's audience/profile access, mint short-lived URLs for every HLS resource, and rewrite playlist references. The existing Storage policies currently authorize original media paths, not these derived HLS objects. Do not make either bucket public as a workaround.

## Not yet connected to new uploads

The editor still creates Mux uploads for new videos. This branch has not changed that flow. The next integration step must update the upload and playback paths together, retain Mux fallback for old assets, and only enqueue after the original video has uploaded successfully to Supabase Storage.

## Safety and deployment

- Do not deploy Cloud Run publicly; require authenticated invocation.
- Keep `SUPABASE_SERVICE_ROLE_KEY` in Secret Manager.
- Do not run the legacy Spotlight worker against the shared queue.
- Do not apply the migration or enable billing as part of this foundation work.
- Do not deploy until the playback endpoint and Android playback tests are complete.
- Cloud processing and video delivery are separate cost centres.
