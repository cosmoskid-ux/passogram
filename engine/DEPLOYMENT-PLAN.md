# Passogram Engine — private, free-first deployment plan

Status: controlled Preview integration. The shared queue migration is applied to the existing Passogram Preview project, and the authenticated playback Edge Function is deployed there. The Cloud Run worker and Scheduler are NOT deployed. No Google Cloud billing was activated, no Cloud Run resources were created, and production `main` remains untouched.

## Current verified build

- Branch: `passogram-engine-integration`
- Latest branch commit: `3485ea2528907d974ab48e39422bfd8bba89935e` (documentation-only; verification run queued at last check).
- Latest code-change verification: commit `27c85204d71411eca430f2371801aa233f3cae59`, GitHub Actions run `50519790595` — passed.
- Container: `engine/Dockerfile` installs FFmpeg and runs the Node worker as the unprivileged `node` user.
- Existing Supabase project: `pghvjyxjamcybnsokfmj`; `passogram-media` and `spotlight-media` remain private.
- Migration `add_shared_passogram_video_queue` is applied to Preview. `passogram-playback` is ACTIVE version 1 with JWT verification enabled.
- The worker and Scheduler are not deployed. No billing activation or production rollout has occurred.

## Initial Cloud Run service profile

Use these conservative settings for the first controlled test:

| Setting | Value |
| --- | --- |
| Service | `passogram-engine` |
| Authentication | Require authentication; never allow unauthenticated invocations |
| Minimum instances | `0` (scale to zero) |
| Maximum instances | `1` |
| Maximum concurrency | `1` |
| CPU | `1 vCPU` |
| Memory | `2 GiB` |
| Billing | Request-based (default); do not enable always-allocated CPU |
| Request timeout | `30 minutes` |
| Input limit | `100 MiB` (matches the currently verified bucket limit) |
| Video duration guardrail | `10 minutes` |
| Runtime service identity | Dedicated service account; no broad project-owner role |

The worker handles one queue item per request. Keep the Cloud Run request timeout within Cloud Scheduler's 30-minute HTTP-target deadline; the worker's FFmpeg step is capped at 20 minutes, leaving time for download, upload and completion. One instance and concurrency one are intentional initial guardrails; the database claim/lease RPC remains the authoritative protection against duplicate job claims.

## Region decision — not locked yet

Supabase is in the London region. Two trade-offs need to be acknowledged before deployment:

- `europe-west2` (London) is geographically close to Supabase and should reduce processing round-trip latency.
- Google's published Cloud Run Free Tier includes a small outbound-transfer allowance specifically from North America. A `us-central1` deployment aligns better with that allowance, but transfers to the London Supabase project cross regions and may be slower.

For a strict free-first pilot, `us-central1` is the cost-oriented candidate, not a promise of zero cost. Confirm actual regional network pricing and measure a test transfer before choosing. Do not deploy until an adult account owner has reviewed the billing implications.

## Secrets and identities

1. Store the Supabase service-role key in Secret Manager as `passogram-supabase-service-role`. Never put it in GitHub, app code, an ordinary environment variable, or chat.
2. Attach a dedicated Cloud Run runtime service account to the service. Grant it only Secret Manager Secret Accessor on that one secret.
3. Give a separate Cloud Scheduler caller service account only the Cloud Run Invoker role on this service.
4. Cloud Scheduler must call `POST /process` using an OIDC token. The OIDC audience must be the Cloud Run service URL. Do not trust scheduler-identifying HTTP headers as authentication.
5. Keep `/healthz` behind the same Cloud Run authentication boundary. Do not make the service public.

The app's Supabase URL can be configured as the non-secret value:

`https://pghvjyxjamcybnsokfmj.supabase.co`

Runtime secret mapping:

- `SUPABASE_URL` → the project URL above
- `SUPABASE_SERVICE_ROLE_KEY` → Secret Manager secret `passogram-supabase-service-role`, latest enabled version

## Queue dispatcher

Use one Cloud Scheduler HTTP job, initially on a five-minute schedule, with:

- Target: the private Cloud Run service URL plus `/process`
- Method: POST
- Authentication: OIDC with the dedicated caller service account
- OIDC audience: base Cloud Run service URL (without `/process`)
- Attempt deadline: no more than the documented 30-minute HTTP-target maximum
- Retry policy: conservative; database leases and bounded queue retries remain authoritative

Cloud Scheduler is at-least-once delivery. Duplicate dispatch requests are possible, so the worker must continue to rely on atomic database claims and lease tokens rather than assuming one request equals one unique job.

## Free-first cost guardrails

Published Google Cloud allowances are not a blanket free hosting promise:

- Cloud Run request-based Free Tier currently lists 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds per month; outbound transfer allowance is limited to 1 GB from North America.
- Cloud Scheduler currently includes 3 jobs per billing account per month; use only one job.
- Storage, Artifact Registry, image builds, network transfer outside allowances, logs, and Supabase usage can have separate limits or charges.
- An active Google Cloud billing account is required to use the Free Tier. Staying within the limits is necessary for no-charge use; exceeding them can create charges.

We must monitor compute, memory, storage, logs and network transfer. Do not assume occasional student uploads guarantee that every component stays free. If a required service or expected traffic would exceed the no-charge allowance, pause rather than silently enable paid usage.

## Deployment gates — all must be checked first

- [ ] Adult account owner reviews and manages any Google Cloud billing account; no payment details are requested from the teen in chat.
- [ ] Confirm chosen region and estimate cross-region data transfer.
- [ ] Create the runtime and scheduler service accounts with the narrow roles above.
- [ ] Store the service-role key in Secret Manager.
- [ ] Confirm the Cloud Run service is private and scaling/concurrency limits are set.
- [x] Apply and verify the Supabase queue migration on Passogram Preview (completed with explicit approval).
- [x] Deploy and verify the authenticated `passogram-playback` Edge Function on Preview (ACTIVE version 1, JWT verification enabled).
- [ ] Deploy worker and scheduler only after the cost review and explicit go-ahead.
- [ ] Test one small video upload end-to-end, then verify HLS playback, audience privacy, retries and cleanup on Android.
- [ ] Keep production `main` untouched until the integration branch passes real tests.

## Official pricing and security references

- Cloud Run pricing and Free Tier: https://cloud.google.com/run/pricing
- Google Cloud Free Tier requirements: https://docs.cloud.google.com/free/docs/free-cloud-features
- Cloud Scheduler pricing: https://cloud.google.com/scheduler/pricing
- Cloud Scheduler OIDC authentication: https://docs.cloud.google.com/scheduler/docs/http-target-auth
- Cloud Run request timeout: https://docs.cloud.google.com/run/docs/configuring/request-timeout
- Cloud Run concurrency: https://docs.cloud.google.com/run/docs/about-concurrency
