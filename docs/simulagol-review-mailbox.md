# SimulaGol Play reviewer mailbox

Status on 2026-11-27: production mailbox and domain verified; one SMTP self-test arrived in Inbox. Google reviewer identity still needs creation.

The owner authorized backend-only provisioning of `play-review@simulagol.com`. Authenticated SSH operator maintenance created an isolated `SimulaGol` organization (`simula-gol`), disabled outreach, and created a passwordless non-admin mailbox owner with viewer membership, a reviewed local identity control and the six canonical native folders. Existing platform administrator access is retained. No Google binding, password, session, delegate, campaign or outreach account was created. DKIM private material stays in the production database.

Public receipt: [receipt.json](evidence/simulagol-review-mailbox-2026-11-27/receipt.json). Notion entry: https://app.notion.com/p/425b7a6861218197864cc9a7cc05962c.

## Operator commands

Run from the Xmail repository. The host file supplies only `HETZNER_IP`; database credentials and the encryption key are read inside the already-running production container.

```powershell
node scripts/ops/provision-simulagol-review-mailbox.mjs --plan
node scripts/ops/provision-simulagol-review-mailbox.mjs --inspect --ssh-env-file .env
```

The explicit `--apply --ssh-env-file .env` operation was already performed successfully. Default invocation is offline. Apply uses an atomic transaction, bounded locks/timeouts and conflict checks; inspect is read-only. Inspect before retrying an interrupted apply. Do not change existing users, forge owned sessions or mark DNS verified without public evidence.

## DNS publication and verification

The public-only receipt contains exact MX, verification TXT, SPF and DKIM TXT records. Publish only missing records for `simulagol.com`, preserving website/API DNS and any existing mail policy. MX target is `mx.skale.club`, priority 10. The proposed SPF authorizes only MX (`v=spf1 mx ~all`); reconcile any future relay requirement with the actual sending configuration. No DMARC reporting address was invented.

The available Xmail Cloudflare token returned 403 for the SimulaGol zone; refreshed Wrangler OAuth has no DNS-write scope. The owner then explicitly requested using the authenticated Chrome Cloudflare session. Added six missing records through that UI: MX, verification TXT, SPF, DKIM TXT, DMARC (`v=DMARC1; p=none`, no reporting address) and DNS-only Return-Path CNAME (`rp` to `rp.skale.club`). Preserved all five pre-existing site/API/assets/Google-verification records. No token or permission was created.

Ran the existing production `checkDomainDns` routine through SSH and additionally matched the full DKIM public key. All six public DNS checks passed before an explicit bounded update persisted the verifier's statuses/timestamp. Separate read-back confirms `verified` throughout. The verifier CLI defaults to an offline plan and uses `--inspect` / `--apply --ssh-env-file .env`; it cannot activate this pinned domain without all checks passing. Evidence: [domain-verification.json](evidence/simulagol-review-mailbox-2026-11-27/domain-verification.json).

An idempotent self-test CLI sends only from/to this mailbox through the public MX on port 25 with mandatory certificate-verified STARTTLS and this domain's DKIM. The exact message was accepted and observed in Inbox. No external provider was involved. The actual Google verification message subsequently arrived in Inbox and Google accepted its code during signup. Signup is now at the new-password form; manual password entry/confirmation/submission, Google identity completion and playable SimulaGol access remain pending. No personal birth date or verification code is retained.

## Verification

- `node --test scripts/ops/provision-simulagol-review-mailbox.test.mjs`: 4 pass, 0 fail. Offline mocks cover argument guards, read-only inspection, encrypted native placeholder, pending apply, conflicts and incomplete-folder rollback.
- Real production inspection before apply: no matching organization/domain/user/mailbox.
- Explicit production apply: one organization/domain/user/mailbox/control created, plus six folders.
- Separate read-only production inspection: all expected records present, password absent, domain verified, six folders, all created flags false.
- Mail health OK; IMAP TLS certificate and hostname verified.
- Public DNS: all six application checks pass; full public DKIM key matches. Stored domain/status readback passes.
- SMTP self-test: accepted with certificate-verified STARTTLS, stored as message d7ba74b0-442d-4619-a96e-9c038b708e27 in Inbox. Repeated command reads the same message instead of sending a duplicate. External Google verification delivery and code acceptance: observed pass. Google signup completion/sign-in and playable reviewer access: Not run.
- Studio validator: Incomplete at 45 seconds; scoped diff checks pass. No deployment, migration, restart or paid resource was performed.

Delegation: `mailbox_invariants` used gpt-6-luna for read-only research; `provision_review_mailbox` used gpt-6.2-sol/high for the CLI and focused offline test. Root audited and executed production work; exact root model ID was not exposed.
