# Passogram Engine foundation

An isolated Cloud Run worker. This directory does not change the Passogram web app, Supabase schema, or existing Mux playback.

## Current scope

- Private HTTP service: `GET /healthz` and `POST /process`.
- Processes at most one queued Spotlight video per request.
- FFmpeg creates HLS renditions with maximum-height targets of 426p, 720p and 1280p.
- Output is written to the existing `spotlight-media` bucket.
- The worker updates the existing `spotlights` and `spotlight_processing_jobs` tables.

## Required database contract

The worker expects the Spotlight queue schema described in the earlier processing migrations. The current `main` branch does not include those migrations. Confirm the migration history, table columns, bucket and policies in the intended Supabase project before deployment. No migration is included or executed here.

## Initial guardrails

Defaults: 250 MiB input and 10 minutes duration. These are initial limits for testing, not final product policy. The source is downloaded as a stream with a byte limiter, inspected with ffprobe, and processed in a temporary directory that is removed after the job.

## Private deployment requirements

- Cloud Run must require authentication. Never deploy with `--allow-unauthenticated`.
- Grant invocation only to a dedicated trusted service account.
- Store `SUPABASE_SERVICE_ROLE_KEY` in Secret Manager; never expose it to the browser or commit it.
- Set concurrency to 1, begin with one maximum instance, and set a request timeout appropriate to the configured duration.
- Monitor CPU, memory, execution time, failures and storage use.
- Do not deploy or enable billing until an adult account owner has reviewed and approved the cloud account and cost controls.

## Known issue before production

The current queue schema has no lease/heartbeat. If a container is terminated after claiming a job, it may remain in `processing`. A reviewed lease and stale-job recovery migration plus bounded retry policy are required before production. Do not reset processing rows manually while a worker may still be running.

## Local checks

From this directory:

```sh
npm install
npm run check
docker build -t passogram-engine .
```

These commands do not deploy anything or change Supabase.
