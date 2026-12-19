# Passogram Engine: Unified video pipeline

## Scope

Passogram Engine is the processing path for uploaded videos in all four experiences:

- Posts
- Reels
- Moments
- Spotlights

Photos remain on the existing image-storage path and do not need FFmpeg processing.

## Existing application records

The current editor branch stores Posts, Reels and Moments in `public.media_items`. The app writes these fields:

- `id`, `owner_id`, `content_type` (`Post`, `Reel`, `Moments`)
- `media_path`, `media_mime_type`, `processing_status`
- `moment_collection_id` for Moment collections
- caption, audience, trim, mute, filter, text and sticker metadata

Spotlights are stored separately in `public.spotlights`, with `id`, `owner_id`, `media_path`, `media_type`, `expires_at`, `processing_status` and `playback_variants`.

The current upload code still creates Mux uploads for videos in both paths. The app also supports Supabase Storage paths and older Mux playback references. Those existing playback paths must remain readable during migration.

## Target processing flow

1. The app uploads the original video to the existing Supabase Storage location.
2. A database queue records the target type, target row ID, owner, source bucket/path and processing state.
3. The private Cloud Run worker claims one job atomically.
4. FFprobe validates the input; configured file-size and duration limits are enforced.
5. FFmpeg creates adaptive HLS renditions and a master playlist.
6. The worker uploads derived files to Supabase Storage and verifies that the playlist and at least one segment can be read.
7. The worker updates the correct source row with the ready state and playback metadata.
8. The app uses the processed HLS output for new videos. Existing Mux assets continue using their current playback path.

## Queue requirements before production

The shared queue should be independent of either source table and contain:

- A constrained target type: `media_item` or `spotlight`
- Target row ID and owner ID
- Source bucket and source path
- Status, progress, attempts and bounded error text
- Created/updated timestamps
- Lease expiry / heartbeat fields for abandoned-job recovery
- A uniqueness rule preventing duplicate active jobs for the same target

The queue must be private to the service role. A database function or tightly controlled server-side path should enqueue jobs; clients must not be able to claim or complete jobs.

## Important safeguards

- Do not remove Mux playback code or delete existing Mux assets as part of this work.
- Do not change the live app or main branch during foundation work.
- Do not deploy Cloud Run publicly; require authenticated invocation.
- Do not run the legacy Spotlight worker and the new worker against the same queue concurrently.
- Add bounded retries and lease recovery before production use.
- Preserve Spotlight's 24-hour expiry and ensure signed playback URLs do not outlive the content.
- Confirm the live database schema and bucket policies before writing or applying migrations.
- Verify HLS playlist references, audio/no-audio inputs, portrait/landscape media, and playback on Android before cutover.
- Processing and video delivery are separate cost centres; this pipeline does not by itself guarantee free or perfectly smooth playback.

## Current status

The isolated worker container builds in CI. It has not yet been deployed or validated against real Supabase video records. The next implementation step is to verify the authoritative `media_items` schema and storage policies, then add the shared queue and recovery migration on this feature branch only.
