# Passogram email OTP configuration

Target project: **Passogram Preview** (`pghvjyxjamcybnsokfmj`). Do not apply these settings to production until the preview flow has been tested and approved.

The preview app now requests and verifies six-digit email OTPs through Supabase Auth. Supabase's email template must use `{{ .Token }}` (not `{{ .ConfirmationURL }}`) or Supabase will continue sending a link instead of a code.

## Dashboard settings

In the Supabase Dashboard for **Passogram Preview**:

1. Open **Authentication → Email Templates**.
2. Update **Change Email Address** to the code-only template below. This is the template used when Passogram attaches an email to an existing anonymous account.
3. Also update **Confirm signup** to the same code-only template for compatibility with any older signup-based accounts.
4. Open **Authentication → Providers → Email** and set **Email OTP Expiration** to **600 seconds** (10 minutes).
5. Save the changes and test registration plus guest-account upgrade using a separate test account. Do not test by replacing the email on the existing personal account.

## Code-only email template

Subject: `{{ .Token }} is your Passogram verification code`

HTML content:

```html
<h2>Verify your Passogram email</h2>
<p>Enter this six-digit code in Passogram to verify your email address:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:8px">{{ .Token }}</p>
<p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
```

Keep `{{ .ConfirmationURL }}` out of both verification templates. Password-reset emails are a separate recovery flow and remain link-based in this implementation.

## App behaviour

- Six-digit numeric code entry with mobile one-time-code autofill.
- Verification uses Supabase `verifyOtp` with the appropriate `signup` or `email_change` type.
- Resend uses Supabase Auth and enforces a 60-second in-app cooldown.
- Expired or incorrect codes are reported by Supabase Auth; users can request a fresh code after the cooldown.
- Existing anonymous account identity is preserved; the app does not create a replacement user during upgrade.
