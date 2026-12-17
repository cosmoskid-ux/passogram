# Passogram account management blueprint

Status: approved product decisions; implementation is staged on `feature/account-management`.
This document records the agreed behaviour before UI and session changes are made.

## Profile and settings corrections
- A profile background photo affects only that profile's header: from the top of the profile page through the area above the bio.
- It must not alter the global Passogram wallpaper, theme, or other screens.
- Remove Activities and Follow Requests from Settings.
- Follow Requests are handled from the existing Notifications screen/button.

## Multiple accounts on one device
- Support multiple saved Passogram accounts on one device.
- Account switcher shows each saved account's profile photo and username, and clearly marks the active account.
- Include Add Account and Remove From This Device.
- Removing an account from this device must not delete the remote Passogram account.
- Selecting another account requires PIN or supported device biometric authentication every time.
- Switching should happen immediately after successful verification, without a cinematic delay.
- Each account retains its own unread notifications, follow requests, private chats, unread message counts, notification preferences, activity state, drafts, and last-viewed screen.
- Notification sound remains consistent across accounts.
- Never mix messages, drafts, profile state, or notifications between accounts.

## Session and security requirements
- Keep each account's Supabase session separate. Do not implement switching by sharing one refresh token or by globally signing out every device.
- Supabase's JavaScript sign-out defaults to global scope; local scope must be explicit for device-local session removal.
- Saved refresh tokens must not be stored as plaintext. Use authenticated encryption with a key derived from a user PIN, and keep derived keys only in memory.
- A PIN must never be stored as plaintext. Provide a safe recovery path that requires re-authentication to re-enrol a PIN.
- Biometric unlock is only offered when the browser/device supports a suitable platform authenticator; otherwise use the PIN.
- Existing account IDs, anonymous-to-permanent upgrade behaviour, and existing content must remain intact.
- Do not introduce duplicate-email registration or weaken Supabase's email uniqueness rules.

## Account recovery, email, and deletion
- Account recovery restores access to the existing account; it does not silently create a duplicate.
- Users can change their registered email after verifying the new address with a one-time code.
- Account deletion hides the account from public Passogram surfaces immediately.
- During a 30-day recovery window, retain the data securely so the owner can cancel deletion and restore the account.
- After 30 days, permanently delete the account and associated data, subject to legally required retention. Release the email for registration only after deletion is complete.
- During the pending-deletion window, private conversations disappear from both participants' inboxes. If deletion is cancelled, the conversation can be restored.

## Implementation order
1. Correct profile-only background storage/rendering and move follow-request handling into Notifications.
2. Add an encrypted per-device account-session vault and account switcher UI.
3. Add PIN enrolment, mandatory verification on every switch, and supported biometric unlock where feasible.
4. Preserve account-specific app navigation/drafts/notification state.
5. Implement email change/recovery and the 30-day deletion lifecycle with server-enforced deletion and restoration.
6. Build, type-check, inspect deployment workflows, and test with two separate accounts before sharing a preview.

## Explicitly not approved
- Duplicating a registered email across multiple accounts.
- Deleting an account when merely removing it from the device.
- Changing the global Passogram appearance when a profile cover photo is uploaded.
- Storing PINs or refresh tokens as plaintext.
