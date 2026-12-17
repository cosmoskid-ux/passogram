# Passogram email OTP setup

Target project: **Passogram Preview** (`pghvjyxjamcybnsokfmj`). Do not apply authentication changes to production until preview testing is complete.

## Current app implementation

The app already has:
- Six-digit numeric code entry with mobile one-time-code autofill.
- Supabase `verifyOtp` handling for `signup` and `email_change`.
- A 60-second resend cooldown.
- A guest-account upgrade flow that uses `auth.updateUser({ email })` and checks that the original user ID is unchanged.

**Important:** Keep the anonymous-to-permanent upgrade flow. Do not replace it with a new sign-up call, because that could create a different user ID and separate the existing profile/content from the account.

## Why the dashboard template instructions are not currently usable

Supabase currently shows **“Set up custom SMTP to edit templates”** in this project. The template editor therefore cannot be used until an email delivery method is configured. The app's code-entry screen does not itself make Supabase send a code.

The old template-only instructions (replace `{{ .ConfirmationURL }}` with `{{ .Token }}`) are valid only when the dashboard allows editing the relevant templates and a working email delivery service is configured. They are not a complete solution in the current project state.

## Supported route to code-only email: Supabase Send Email Hook

Official guide: https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook

A Send Email Hook can receive Supabase's generated OTP and hand it to an external email provider. It replaces Supabase's built-in email sending; it does **not** deliver email on its own and it does **not** remove the need for a provider.

The hook payload includes `email_data.token` (the six-digit code), `email_action_type`, and token-hash fields. The hook must:
1. Verify the Standard Webhooks signature before trusting the request.
2. Accept only the expected authentication email actions.
3. Send the OTP using a real email provider's authenticated API.
4. Return HTTP 200 only after the provider accepts the message.
5. Never log or expose the OTP, webhook secret, or provider API key.

### Special handling for Passogram's email-change flow

Passogram upgrades existing anonymous accounts with an email change. If Supabase **Secure Email Change** is enabled, the hook can receive two codes and must send both:
- Current address: `user.email`, paired with `email_data.token` and `email_data.token_hash_new`.
- New address: `user.new_email`, paired with `email_data.token_new` and `email_data.token_hash`.

The suffixes are counterintuitive. Do not assume `token_new` belongs to the new address without checking the documented mapping. If Secure Email Change is disabled, the payload contains one code for the new address. The implementation must explicitly handle the setting actually used by the project and test it before launch.

## Provider requirement and cost

A Send Email Hook still needs an email provider that permits sending to arbitrary users. A provider may require a verified sender address or domain, and free-tier terms can change. Do not use a made-up sender such as `noreply@yourdomain.com`, do not put provider credentials in frontend code or GitHub, and do not promise that a free no-domain sender will work.

No provider has been confirmed for this project yet. Until one is confirmed, the hook cannot safely send real verification emails. Do not enable the hook with a placeholder or deploy a function that returns success without delivering the code; that could leave users unable to verify their accounts.

## Safe preview rollout checklist

1. Confirm a provider that can send to arbitrary recipient addresses and verify its sender requirements and free-tier limits.
2. Store the provider API key and Standard Webhooks secret as Supabase Edge Function secrets (never in the repository or browser app).
3. Implement and deploy the hook to **Passogram Preview only**, with signature verification and the email-change token mapping above.
4. Enable the Send Email Hook in Preview only. Keep the Email Provider enabled as required by Supabase's documented hook configuration.
5. Test ordinary email signup, anonymous-account upgrade, resend, expired/incorrect codes, and the configured Secure Email Change behavior using a separate test account.
6. Confirm the same user ID and existing content remain after upgrade.
7. Only after all tests pass, consider a separately reviewed production rollout.

## Password recovery

The current app uses a password-reset link for the separate **Forgot password** flow. This setup changes verification emails only; do not accidentally break password recovery while changing the hook.
