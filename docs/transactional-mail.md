# Transactional e-mail route

One other server (first use: Xphere sending SimulaGol player notices) hands Xmail one finished
message at a time. Xmail queues it, signs it with DKIM, delivers it, and reports the outcome.
No tracking is added.

Code: `src/server/routes/transactional.ts`, `src/server/jobs/processTransactional.ts`,
`src/server/lib/transactional/`, migration `083_transactional_messages.sql`.

## Settings

| Name | |
| --- | --- |
| `XMAIL_TRANSACTIONAL_API_KEY` | required, at least 32 characters, used by nothing else |
| `XMAIL_TRANSACTIONAL_ORG_ID` | required, organization that owns the queue and its suppression list |
| `XMAIL_TRANSACTIONAL_FROM_EMAIL` | required, the only sender address |
| `XMAIL_TRANSACTIONAL_FROM_NAME` | optional |
| `XMAIL_TRANSACTIONAL_DAILY_LIMIT` | optional, default 30 accepted messages per UTC day. Keep it above the caller's own daily plan (Xphere `SIMULA_GOL_XMAIL_DAILY_LIMIT`): messages the caller planned yesterday and retried today count here today |

Without all three required values, or with an invalid limit, the feature is closed: the route
answers 503 and no job is scheduled. A partial configuration logs a warning at startup naming
the missing variables.

In production the settings come from one host file, `/etc/xmail-transactional.env` (root, mode 0600,
one `NAME=value` per line, no quotes). The deploy script checks it and passes it to the container.
Do not add them to `/opt/xmail/owned-runtime-ops/production-base.env`: the deploy policy requires that
file to equal the environment of the container it replaces, so a new name there refuses the release.

## Contract

Base `/api/transactional`, header `Authorization: Bearer <XMAIL_TRANSACTIONAL_API_KEY>`. The
outreach service key and user sessions do not work here.

`POST /messages`

```json
{ "idempotencyKey": "<event uuid>", "to": "a@b.c", "subject": "...", "html": "...",
  "text": "...", "unsubscribeUrl": "https://...", "expiresAt": "2027-01-01T00:00:00Z" }
```

`expiresAt` and `text` may be omitted; unknown fields are refused. Answers:

| Status | Body |
| --- | --- |
| 202 | `{id, status, duplicate}` |
| 409 | `{error: "idempotency_conflict", id, status}` (same key, different content) |
| 400 | `{error: "invalid_request", fields: [...]}` (names only) |
| 401 | `{error: "invalid_token"}` |
| 422 | `{error: "recipient_suppressed"}` |
| 429 | `{error: "daily_limit_reached"}` or `{error: "rate_limited"}`, with `Retry-After` |
| 503 | `{error: "transactional_disabled"}` or `{error: "queue_paused"}` |
| 500 | `{error: "internal_error"}` |

A repeated key is answered (202 duplicate or 409) before suppression, limit and pause.
The application-wide `/api/` limiter also applies; its 429 body is different.

`GET /events?after=<cursor>&limit=1..200` (default 100) returns
`{events: [{cursor, id, idempotencyKey, outcome, code, suppressed, occurredAt}], nextCursor}`.
Cursors are decimal strings that only grow. A message appears again, with a new cursor, when its
outcome changes (delivered, later bounced). `nextCursor` equals `after` when there is nothing.
No address is returned.

`outcome`: `delivered_to_server`, `failed`, `uncertain`, `bounced`.
`code`: `no_such_user`, `policy_refused`, `expired`, `no_answer`, `bounce_permanent` or null.
A message whose address was suppressed after it was accepted is not sent: `failed`, code null,
`suppressed: true`.

## States

`queued` → `sending` → `delivered_to_server` | `retry` | `failed` | `uncertain`.

- The attempt is committed as `sending` before anything is sent. A row left in `sending` for
  10 minutes becomes `uncertain`. `uncertain` is never sent again.
- SMTP 4xx, or a failure proven to be before the message body: `retry` after 5 min, 15 min,
  1 h, 3 h, then every 6 h, until the earlier of `expiresAt` and 24 h after acceptance, then
  `failed` / `expired`.
- 5xx: `failed`. `550` with `5.1.1` is `no_such_user` and suppresses the address; any other 5xx
  is `policy_refused` and does not.
- No answer once the body started: `uncertain` / `no_answer`.
- The next MX host is tried only after a transient failure that happened before the body.
- At least 3 seconds separate two sends to the same recipient domain.
- Without a DKIM key for the sender domain (or when a relay would make Xmail skip its own
  signature) nothing is sent, no attempt is used and the queue pauses with `dkim_missing`.

Bodies are erased when a message reaches a final state. Rows are deleted after 90 days, after
which the same idempotency key would be accepted again.

## Bounces

Every 5 minutes the job reads mail received in the last 14 days by the native mailbox of the
sender address (inbox and spam; nothing is marked read or deleted). A delivery report counts when
it says `Action: failed` with a `5.x.x` status and returns the original headers or message; the
original is matched by its `Message-ID` only. Reports that return neither are not matched.
Without a native mailbox this step does nothing.

## Breaker and resume

The queue pauses, with one Telegram ops alert, after 5 permanent refusals in a row, or when
permanent refusals exceed 5% of the last 100 finished messages with at least 20 finished.
Expired and suppressed-before-send messages do not count. While paused nothing is sent and new
messages get 503 `queue_paused`; expiry and cleanup continue.

```sh
npx tsx scripts/transactional-queue.ts --status
npx tsx scripts/transactional-queue.ts --resume
```

Both need `DATABASE_URL` (or `DIRECT_URL`) and `XMAIL_TRANSACTIONAL_ORG_ID`. After a resume the
breaker only looks at outcomes that came later.

## Switching on

1. Apply `supabase/migrations/083_transactional_messages.sql` and record it in the ledger.
2. Install the matching backup and maintenance guards (79 tables, 83 migrations) on the hosts
   that run them, at the same time, or the nightly owned backup fails.
3. Make sure the sender domain has a DKIM key in Xmail and published DNS, and create the native
   mailbox for the sender address, owned by a member of the organization.
4. Write `/etc/xmail-transactional.env` on the host.
5. Deploy.

## Switching off

Move `/etc/xmail-transactional.env` away and redeploy (a file with a missing value refuses the deploy). The route answers 503
and the jobs are not scheduled. Queued messages stay in the table; if the feature is switched on
again, those past their deadline become `expired` and the rest are sent.
