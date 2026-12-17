# Passogram Account Platform — Implementation Plan

Status: approved blueprint; implementation not yet complete.
Target: preview branch `feature/editor-foundation` only. Production `main` remains untouched.

## Non-negotiable preservation rules
- Preserve existing posts, Reels, Moments, Spotlights, messages, follows, profile data, media ownership, and current working screens.
- Never replace an existing anonymous Supabase user during account upgrade. Link email identity to the same user where possible.
- Do not silently merge an anonymous user into a different existing account. Require explicit sign-in and a deliberate data-migration strategy if that case occurs.
- Do not expose service-role credentials or private email-to-username mappings in the browser.
- Do not claim features are complete until build, database checks, and preview verification pass.

## Phase 1 — Authentication foundation
- Branded opening screen with the supplied official Passogram logo and purple-nebula visual treatment.
- Log in / Create account entry points.
- Email-or-username plus password login; username resolution must happen server-side without exposing email addresses.
- Persistent sessions, last-used identifier only (never persist passwords), loading/error/retry states, password visibility, keyboard submission, and safe cancel behaviour.
- Registration fields: email, unique username, display name, password/confirmation, date of birth, Terms and Privacy acceptance.
- Email verification, resend, pending-verification resume, and a branded Welcome to Passogram transition.
- Forgot-password flow; successful reset returns to login.
- Optional 2FA, recovery codes, trusted devices, session history, individual/all-device sign-out, new-device alerts, and suspicious-login challenges.
- Existing anonymous sessions remain usable during email verification. Upgrade with Supabase Auth identity-linking/update-user flow; verify the project’s manual-linking configuration before enabling it.

## Phase 2 — Onboarding and identity
- Optional avatar and bio.
- At least three interest categories.
- Follow at least five real active Passogram accounts before first Home entry; no repeat requirement for returning users.
- Save safe registration progress without storing passwords in local storage.
- Username changes limited to once every 31 days; display names unrestricted.
- Email changes require verification before replacing the old email; notify old address.
- Avatar changes unrestricted; public/private switching supported.
- Existing followers remain approved when switching to private.
- Remove follower, restrict, block, follow-request notifications, and bulk request actions.

## Phase 3 — Account lifecycle and data rights
- Temporary deactivation with account data preserved.
- Permanent deletion with a 30-day cancellation window.
- Delivered messages remain visible to recipients with deleted-account attribution; account-owned public content and relationships are removed according to a documented retention policy.
- Private data export as an organised ZIP archive with secure, expiring download links.

## Phase 4 — Security and notifications
- Central Security Dashboard with password, 2FA, recovery, devices, sessions, and security alerts.
- Explainable security score; optional protections are recommendations, not false claims of account safety.
- Critical security alerts remain enabled; ordinary notification categories are configurable.
- Notification history, read/unread, mark-all-read, individual deletion, and clear-history actions.
- Review and remediate existing RLS/security-advisor findings before adding new account-sensitive tables or functions.

## Phase 5 — Supporter and creator economy
- Distinct identity/official/creator verification from permanent Bronze/Silver/Gold/Platinum supporter recognition.
- Voluntary donations, optional public supporter wall, personal receipts, and transparent use-of-funds reporting.
- Wallet with M-Pesa-first Kenya launch, top-ups, receipts, refunds, spending limits, and transaction history. No peer-to-peer wallet transfers.
- Personal spending balance and creator earnings are separate ledgers.
- Gifts and paid subscriptions first; advertising revenue share and international payouts later.
- Creator Studio available to all; monetisation tools unlock only when published eligibility rules are met.
- Creator payouts only from cleared revenue, with transparent splits, fees, tax handling, and M-Pesa withdrawal support.

## Required technical safeguards
- Supabase Auth: verify current email confirmation, manual identity-linking, CAPTCHA/rate limits, password security, and redirect URL configuration before release.
- Username login: server-side resolution and authentication; never return an account’s email to the client and avoid account-enumeration responses.
- Enforce security-sensitive limits on the server, not only in UI.
- Every exposed table has RLS policies designed for its actual access model. Anonymous users must be distinguished from permanent users using the JWT `is_anonymous` claim where needed.
- No service-role key in client code.
- Payments require a real provider integration, webhook signature verification, idempotency, reconciliation, refunds/disputes, and compliance review before real money is accepted or paid out.
- Age/date-of-birth handling, privacy notices, consent, and age-appropriate safeguards must be reviewed before public release.

## Implementation order
1. Audit and test the existing preview branch and Supabase schema.
2. Build and test authentication UI and session restoration.
3. Implement account linking, username login, verification, and recovery.
4. Add onboarding and identity management.
5. Add security and notification systems.
6. Add lifecycle/export workflows.
7. Design and integrate payments only after provider, compliance, and operational requirements are confirmed.
8. Run typecheck/build, database security checks, and multi-device preview testing before deployment.

## Current audit findings
- Existing application uses Supabase anonymous sign-ins in several content and engagement paths.
- Existing profile data is also cached locally under `passogram-my-profile`; cloud/local reconciliation must be preserved.
- Existing `public.profiles` rows are keyed to `auth.users.id`, so identity linking to the same Auth user is the safest upgrade path.
- Preview branch uses Supabase project `pghvjyxjamcybnsokfmj`; production must remain isolated.
- Existing schema already contains profiles, follows, follow requests, notifications, media, and calling-related tables. Extend only after reviewing existing definitions and policies.
- Supabase advisors currently report anonymous-sign-in exposure warnings, disabled leaked-password protection, RLS performance warnings, and callable SECURITY DEFINER functions. These require targeted review; do not blanket-change existing policies during the auth rollout.
