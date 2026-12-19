# Passogram Engine: Unified video pipeline

## Scope

Passogram Engine is the processing path for uploaded videos in all four experiences:

- Posts
- Reels
- Moments
- Spotlights

Photos remain on the existing image-storage path and do not need FFmpeg processing.

## Verified live database facts

Read-only inspection of the existing Passogram Preview project confirmed:

- Posts, Reels and Moments share `public.media_items`.
- Spotlights live in `public.spotlights`.
- `media_items` already has `mux_asset_id`, `mux_playback_id`, `processing_status` and `processing_error`; retain these for legacy playback and migration compatibility.
- `media_items.processing_status` defaults to `ready`.
- The live database currently has an enqueue trigger for `spotlights`, but no processing enqueue trigger for `media_items`.
- The Spotlight enqueue function only queues video rows when `processing_requested = true`.
- Both `passogram-media` and `spotlight-media` buckets are private and currently have a 100 MiB object upload limit.
- Existing authenticated Storage read policies check the original media path against `media_items.media_path` or `spotlights.media_path`. They do not automatically authorize derived HLS files under a different path.

These are live-project observations, not assumptions from the feature branch. Do not change the bucket limits or live schema as part of foundation work.

## Existing application records

The current editor branch stores Posts, Reels and Moments in `public.media_items`. The app writes these fields:

- `id`, `owner_id`, `content_type` (`Post`, `Reel`, `Moments`)
- `media_path`, `media_mime_type`, `processing_status`
- `moment_collection_id` for Moment collections
- caption, audience, trim, mute, filter, text and sticker metadata

Spotlights are stored separately in `public.spotlights`, with `id`, `owner_id`, `media_path`, `media_type`, `expires_at`, `processing_status` and `playback_variants`.

The current upload code still creates Mux uploads for videos in both paths. The app also supports Supabase Storage paths and older Mux playback references. Those existing playback paths must remain readable during migration.

## Verified live database facts

Read-only inspection of Passogram Preview confirmed that Posts, Reels and Moments share `public.media_items`, while Spotlights use `public.spotlights`. The media table has legacy Mux asset/playback fields and both source tables have processing status/error fields. The live database currently has a Spotlight-only enqueue trigger; no media-item processing trigger exists. Both `passogram-media` and `spotlight-media` are private buckets with a 100 MiB upload limit. Existing Storage read policies authorize original media paths, not derived HLS files.

## Target processing flow

1. The app uploads the original video to the existing Supabase Storage location.
2. A database queue records the target type, target row ID, owner, source bucket/path and processing state.
3. The private Cloud Run worker claims one job atomically from `passogram_video_jobs`, using a five-minute renewable lease and a bounded retry count.
4. FFprobe validates the input; configured file-size and duration limits are enforced. Until an adult-approved bucket change is made, the worker input limit must not exceed the live 100 MiB bucket limit.
5. FFmpeg creates adaptive HLS renditions and a master playlist. The worker currently caps source size at the verified 100 MiB bucket limit.
6. The worker uploads derived files to a private output location and verifies that the playlist and at least one segment can be read.
7. The worker updates the correct source row with the ready state and stable playback metadata.
8. The app requests short-lived playback URLs when playback begins. Do not save expiring signed URLs as permanent database playback values.
9. The app uses processed HLS output for new videos. Existing Mux assets continue using their current playback path.

## Playback access design requirement

The current worker signs every HLS playlist and segment and rewrites playlists with those signed URLs. That is suitable only for short-lived Spotlight playback when the URLs expire no later than the Spotlight itself. It is not suitable as the permanent playback record for Posts, Reels or Moments: a stored signed URL will eventually expire.

Before the unified worker is production-ready, choose and implement one secure playback approach for long-lived media:

- Store stable object paths and have a trusted server-side playback endpoint mint short-lived URLs for the master playlist and its child resources; or
- Use another access mechanism that preserves private-media audience checks for every playlist and segment.

Do not make the processed bucket public as a shortcut. Ensure that derived HLS objects enforce the same audience/privacy rules as the original media. The current original-path Storage policies do not grant this automatically.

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

## Playback access requirement

A trusted playback endpoint still needs to enforce viewer audience/profile permissions, mint short-lived URLs for every HLS playlist and segment, and rewrite playlist references. Signing only the master playlist does not authorize relative child resources. Do not make the derived HLS objects public. The worker must not be cut over until this endpoint and Android playback tests are complete.

## Important safeguards

- Do not remove Mux playback code or delete existing Mux assets as part of this work.
- Do not change the live app or main branch during foundation work.
- Do not deploy Cloud Run publicly; require authenticated invocation.
- Do not run the legacy Spotlight worker and the new worker against the same queue concurrently.
- Add bounded retries and lease recovery before production use.
- Preserve Spotlight's 24-hour expiry and ensure signed playback URLs do not outlive the content.
- Confirm database schema, bucket limits and Storage policies before writing or applying migrations.
- Verify HLS playlist references, audio/no-audio inputs, portrait/landscape media, and playback on Android before cutover.
- Processing and video delivery are separate cost centres; this pipeline does not by itself guarantee free or perfectly smooth playback.

## Current status

The shared queue migration and worker changes are committed on `passogram-engine-integration`. The worker now handles both target types and uses leases/retries. CI is running. The migration has not been applied, uploads still use Mux, and the secure playback endpoint is not yet implemented. No deployment, billing change, or live database mutation has occurred.
