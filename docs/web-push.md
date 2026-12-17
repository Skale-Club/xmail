# Web Push (new-mail notifications on phones)

The webmail PWA can show a phone notification when new mail lands in a **native INBOX**.

## Where it works

| Device | Requirement |
|---|---|
| Android (Chrome, Edge, Firefox, Samsung Internet) | Works in the browser and in the installed app. |
| iPhone / iPad | iOS/iPadOS 16.4+ and the app **added to the Home Screen** (Share → Add to Home Screen), opened from that icon. In a Safari tab the push APIs do not exist. |
| Desktop Chrome/Edge/Firefox/Safari | Works while the browser is running. |

The user turns it on per device from the bell menu ("New mail notifications" → "Turn on notifications").
The permission prompt only appears from that tap (Safari requirement). "Send test" sends one to every
device of the signed-in user.

## What triggers a notification

- MX delivery (`src/server/mx-server.ts` `storeInbound`) into the INBOX, and local SMTP delivery
  (`src/server/smtp-server.ts` `storeMessage`) into another user's INBOX.
- Only when the row was actually inserted (a duplicate dropped by the unique index does not notify).
- Never for Spam, and never for warm-up mesh traffic: the same rule as the Unified Inbox
  (`lib/unified-inbox/warmup-traffic.ts`). A working `info@` mailbox always notifies.
- Only the mailbox owner is notified (not mailbox delegates).
- Content: sender name (or address) as title, subject as body. Tapping opens
  `/mail/inbox/<message id>?mailbox=<mailbox id>`; the app selects that mailbox once and drops the parameter.

Push is fire-and-forget: it never delays or fails mail delivery. Every failure is logged as `[web-push]`.

## Pieces

| Piece | File |
|---|---|
| Keys, sending, new-mail trigger, warm-up skip | `src/server/lib/web-push.ts` |
| API (`GET /api/push/public-key`, `POST`/`DELETE /api/push/subscriptions`, `POST /api/push/test`) | `src/server/routes/push.ts` |
| Device subscriptions | rows of `user_notifications` with `type = 'push_subscription'` (no new table) |
| Service-worker handlers (`push`, `notificationclick`) | `public/push-sw.js`, loaded via `workbox.importScripts` in `vite.config.ts` |
| Browser side | `src/hooks/usePushNotifications.ts`, `src/components/mail/PushNotificationsSection.tsx` (in `NotificationBell`) |

## Keys and storage

No secret has to be configured and no table was added. **Why:** the owned Postgres backup, its offsite
restore proof and the cutover/maintenance guards pin the exact schema (77 public tables, 81 migrations;
`scripts/ops/xmail-owned-backup.py`, `scripts/ops/prepare-xmail-*.py`, `src/server/staging-http.ts`). A new
table would fail the nightly backup until both hosts are updated, which is a bigger change than this feature.

- **VAPID keys** are derived with HKDF-SHA256 from `OUTLOOK_TOKEN_ENCRYPTION_KEY` (in development
  `XMAIL_DEV_OUTLOOK_TOKEN_ENCRYPTION_KEY`), so every container gets the same pair and nothing is stored.
  Optional overrides: `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` (both, or neither) and `VAPID_SUBJECT`
  (default `mailto:postmaster@$MAIL_DOMAIN`).
- **Subscriptions** are `user_notifications` rows: `type = 'push_subscription'`, `title` = the endpoint
  (identifies the device), `metadata` = `{p256dh, auth, userAgent}`, `read = true`. The bell routes in
  `routes/notifications.ts` exclude that type; the per-user cascade in `lib/cascade.ts` deletes them with the user.

**Rotating `OUTLOOK_TOKEN_ENCRYPTION_KEY` (or changing the override keys) changes the VAPID pair.** Every
device then has to turn notifications on again: the page detects the key mismatch on open and shows "Turn on".

## Operations

- With no key available the API answers `503 push_unavailable`, the bell hides the section, and delivery is
  unaffected.
- Subscriptions the push service reports gone (HTTP 404/410) are deleted automatically.
- An open page re-sends its subscription on every load, which covers subscriptions the browser rotates
  and a different user signing in on the same device (the endpoint moves to that user).
- Logs: `docker logs xmail 2>&1 | grep '\[web-push\]'`.
