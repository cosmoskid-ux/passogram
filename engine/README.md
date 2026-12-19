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

The migration has been applied to the existing Passogram Preview Supabase project and verified. It has not been applied to a production project.

## Playback endpoint foundation

The worker stores stable HLS object paths in `playback_variants`; it does not store expiring signed URLs. A signed master playlist alone does not authorize its relative child playlists and segments.

A first playback endpoint now exists at `supabase/functions/passogram-playback/index.ts`. It uses the caller's JWT for the initial row lookup, so existing RLS policies enforce `can_view_media(owner_id, audience)` for media items and active-Spotlight/profile visibility for Spotlights. Only after that succeeds does it use the service role to read private HLS objects and mint short-lived signed URLs for each segment.

The endpoint returns the master playlist plus rewritten variant playlist text. The app now assembles these into HLS.js-compatible blob playlists, with signed segment URLs inside each variant. The authenticated `passogram-playback` Edge Function is deployed to Passogram Preview (ACTIVE version 1, JWT verification enabled). The app integration remains on this feature branch. Do not make either bucket public as a workaround.

## App integration now present on this branch

New video uploads for Posts, Reels and Moments are stored in the existing private `passogram-media` bucket, then enqueued after the upload and media row are saved. New video Spotlights use the existing private `spotlight-media` bucket and the same queue. Uploads above 6 MiB use the existing resumable TUS Storage upload path where available.

The app checks the Engine playback metadata and assembles the authorized playlists for HLS.js. Existing Mux assets retain their playback fallback; legacy Mux migration code is not used for new Engine uploads.

Still required before a real Engine playback test:
- Build and deploy the Cloud Run worker privately and configure a trusted queue dispatcher (for example, Cloud Scheduler with OIDC); this requires adult account-owner approval for any Google Cloud billing setup.
- Run a real upload through processing and verify HLS playback and audience restrictions on Android.
- Confirm retry behavior, partial-output cleanup, operational limits and actual costs.

Preview foundation already completed:
- Shared queue migration applied and verified.
- Authenticated `passogram-playback` Edge Function deployed and active.
- Test upload, processing, audience restrictions and playback on Android.
- Confirm operational limits, retries, cleanup and actual costs.

## Safety and deployment

- Do not deploy Cloud Run publicly; require authenticated invocation.
- Keep `SUPABASE_SERVICE_ROLE_KEY` in Secret Manager.
- Do not run the legacy Spotlight worker against the shared queue.
- Do not enable billing or create paid resources without explicit approval from the adult account owner.
- Do not deploy the worker publicly. Keep `main` and production untouched until separately approved.
- Cloud processing and video delivery are separate cost centres.
