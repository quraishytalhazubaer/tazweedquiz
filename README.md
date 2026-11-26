# QC Academic Portal

The portal is a React/Vite application backed by Supabase Auth, Database, and Edge Functions.

## Local development

```sh
npm install
npm run dev
```

Use `npm run lint` and `npm run build` to validate changes.

## Fingerprint (passkey) login

After signing in, users can enable or turn off fingerprint login from Account settings. Enabling creates a platform passkey; future sign-ins can use the fingerprint button on the login screen. Turning it off removes all passkeys registered for that account. The browser/device may ask for its configured screen lock or another biometric instead of a fingerprint. Passkeys require HTTPS (localhost is allowed for development) and a device/browser with a platform authenticator. Users can also change their password from Account settings after confirming their current password.

Passkey sign-in is verified by the `passkey-auth` Supabase Edge Function. It does not store a password or reusable session token in the browser. Before enabling the feature in a deployed project:

1. Apply `supabase/migrations/202610280001_passkey_login.sql`.
2. Set the Edge Function environment values:
   - `PASSKEY_ORIGIN`: the exact web origin, including scheme and optional port, for example `https://portal.example.com` (no trailing slash).
   - `PASSKEY_RP_ID`: the host/domain for that origin, without scheme or port, for example `portal.example.com`.
   - `PASSKEY_RP_NAME`: optional human-readable name shown by the device.
3. Deploy the updated `passkey-auth` and `admin-user-management` functions to the same Supabase project. `supabase/config.toml` disables gateway JWT verification only for `passkey-auth`; the function validates authenticated passkey management and enrollment requests itself.
4. Confirm the configured origin and RP ID match the public site before allowing users to enroll.

The function uses Supabase's `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment values supplied to Edge Functions. Do not expose the service-role key in the frontend.

## Assignment browser push notifications

Assignment creation can send a browser push to approved students in the selected batches. Students must opt in on each browser/device; push is delivered by the browser even when the portal tab is closed, subject to browser and operating-system support. It does not send WhatsApp messages. Push delivery is free of per-message WhatsApp charges, but requires HTTPS, internet access, and browser notification permission. On iPhone/iPad, users generally need to add the portal to the Home Screen before enabling web push.

Before enabling it in a deployment:

1. Apply `supabase/migrations/202611250001_push_subscriptions.sql`.
2. Generate a VAPID public/private key pair with `npx web-push generate-vapid-keys`. Keep the private key secret.
3. Configure the Edge Function secrets:
   ```sh
   supabase secrets set VAPID_PUBLIC_KEY="<public-key>" VAPID_PRIVATE_KEY="<private-key>" VAPID_SUBJECT="mailto:admin@example.com"
   ```
4. Deploy `send-assignment-push` with `supabase functions deploy send-assignment-push`.
5. Build the portal with `VITE_WEB_PUSH_PUBLIC_KEY` set to the same VAPID public key. The public key is safe to include in the frontend; never expose the private key.
6. Deploy the site, then ask students to sign in and choose **Push চালু করুন**. They must do this separately on every browser/device where they want notifications.

The portal sends a push after a new assignment is saved (edits do not resend). Notification clicks open the student's assignments page. The delivery result is shown to the staff member who creates the assignment.

## Password recovery

Users can request a password reset email from the login screen and set a new password through the recovery link. In the Supabase Dashboard, add the deployed site origin to **Authentication → URL Configuration → Redirect URLs** so the recovery link can return to the portal.
