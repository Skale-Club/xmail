/**
 * SQL of the transactional queue (migration 083). Every method is scoped by organization.
 *
 * Takes a postgres.js client so tests can hand it a disposable database. The production client is
 * shared with drizzle, which replaces the client's timestamp parsers, so timestamps go in as ISO
 * strings with a cast and come out as epoch milliseconds.
 */
import type postgres from 'postgres'

type Sql = postgres.Sql

/**
 * Held (transaction-scoped) before every nextval of transactional_event_seq, so cursors become
 * visible in order and a reader of the event feed can never skip one. Fixed: never change it.
 */
const EVENT_SEQ_LOCK = 8_317_462_083
const ACCEPT_LOCK_PREFIX = 'transactional-accept:'

export type MessageStatus = 'queued' | 'sending' | 'delivered_to_server' | 'retry' | 'failed' | 'uncertain'

export interface NewMessage {
    organizationId: string
    idempotencyKey: string
    contentHash: string
    fromEmail: string
    recipient: string
    subject: string
    html: string
    text: string | null
    unsubscribeUrl: string
    messageId: string
    expiresAt: Date | null
}

export type AcceptResult =
    | { kind: 'accepted' | 'duplicate' | 'conflict'; id: string; status: MessageStatus }
    | { kind: 'suppressed' }
    | { kind: 'limited'; retryAfterSeconds: number }
    | { kind: 'paused' }

export interface TransactionalEvent {
    cursor: string
    id: string
    idempotencyKey: string
    outcome: 'delivered_to_server' | 'failed' | 'uncertain' | 'bounced'
    code: string | null
    suppressed: boolean
    occurredAt: string
}

export interface ClaimedMessage {
    id: string
    fromEmail: string
    recipient: string
    subject: string
    html: string
    text: string | null
    unsubscribeUrl: string
    messageId: string
    attempts: number
    previousStatus: 'queued' | 'retry'
    /** min(expires_at, created_at + 24h) */
    deadline: Date
}

export interface DueMessage {
    id: string
    recipient: string
}

export interface QueueState {
    pausedAt: Date | null
    pauseReason: string | null
    resumedAt: Date | null
}

export interface FinalOutcome {
    status: 'delivered_to_server' | 'failed' | 'uncertain'
    code: string | null
    response: string | null
    suppressed?: boolean
}

export interface BounceCandidate {
    id: string
    plainBody: string | null
    attachments: unknown
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Some rows hold the JSON array encoded once more as a string (see lib/jsonb.ts). */
function parseAttachments(raw: string | null): unknown {
    const value: unknown = JSON.parse(raw ?? '[]')
    return typeof value === 'string' ? JSON.parse(value) : value
}

const date = (ms: unknown): Date | null => (ms === null || ms === undefined ? null : new Date(Number(ms)))

export function createTransactionalStore(sql: Sql) {
    async function nextEventSeq(tx: Sql): Promise<string> {
        await tx`SELECT pg_advisory_xact_lock(${EVENT_SEQ_LOCK})`
        const [row] = await tx`SELECT nextval('public.transactional_event_seq')::text AS seq`
        return row.seq as string
    }

    async function suppress(tx: Sql, organizationId: string, address: string): Promise<void> {
        await tx`
            INSERT INTO suppressions (organization_id, email_address, source, reason)
            VALUES (${organizationId}, ${address}, 'bounce', 'bounce')
            ON CONFLICT DO NOTHING`
    }

    async function isSuppressed(tx: Sql, organizationId: string, address: string): Promise<boolean> {
        const rows = await tx`
            SELECT 1 FROM suppressions
            WHERE organization_id = ${organizationId} AND lower(email_address) = ${address} LIMIT 1`
        return rows.length > 0
    }

    const transaction = <T>(fn: (tx: Sql) => Promise<T>): Promise<T> =>
        sql.begin((tx) => fn(tx as unknown as Sql)) as Promise<T>

    /** Final state of rows matched by `where`: bodies erased, one new event cursor each. */
    async function finalizeWhere(where: postgres.Fragment, outcome: FinalOutcome, now: Date): Promise<number> {
        return transaction(async (tx) => {
            const rows = await tx`SELECT id, organization_id, recipient FROM transactional_messages WHERE ${where} FOR UPDATE`
            for (const row of rows) {
                const seq = await nextEventSeq(tx)
                const at = now.toISOString()
                await tx`
                    UPDATE transactional_messages SET
                        status = ${outcome.status}, last_code = ${outcome.code}, last_response = ${outcome.response},
                        suppressed = ${outcome.suppressed ?? false},
                        delivered_at = ${outcome.status === 'delivered_to_server' ? at : null}::timestamptz,
                        html = NULL, text = NULL, locked_at = NULL,
                        event_seq = ${seq}::bigint, event_at = ${at}::timestamptz, updated_at = ${at}::timestamptz
                    WHERE id = ${row.id}`
                if (outcome.suppressed) await suppress(tx, row.organization_id as string, row.recipient as string)
            }
            return rows.length
        })
    }

    return {
        /** Insert and daily-limit count in one transaction, serialized per organization. */
        accept(message: NewMessage, dailyLimit: number, now: Date): Promise<AcceptResult> {
            const org = message.organizationId
            return transaction<AcceptResult>(async (tx) => {
                await tx`SELECT pg_advisory_xact_lock(hashtextextended(${ACCEPT_LOCK_PREFIX + org}, 0))`
                const [existing] = await tx`
                    SELECT id, status, content_hash FROM transactional_messages
                    WHERE organization_id = ${org} AND idempotency_key = ${message.idempotencyKey}`
                if (existing) {
                    return {
                        kind: existing.content_hash === message.contentHash ? 'duplicate' : 'conflict',
                        id: existing.id as string,
                        status: existing.status as MessageStatus,
                    }
                }
                if (await isSuppressed(tx, org, message.recipient)) return { kind: 'suppressed' }

                // UTC day, the same window the caller plans its own daily volume with. A rolling window
                // would refuse, for hours after midnight, messages the caller already counts as today's.
                const midnight = new Date(now).setUTCHours(0, 0, 0, 0)
                const [usage] = await tx`
                    SELECT count(*)::int AS used FROM transactional_messages
                    WHERE organization_id = ${org} AND created_at >= ${new Date(midnight).toISOString()}::timestamptz`
                if ((usage.used as number) >= dailyLimit) {
                    return { kind: 'limited', retryAfterSeconds: Math.max(1, Math.ceil((midnight + DAY_MS - now.getTime()) / 1000)) }
                }
                const [state] = await tx`SELECT paused_at IS NOT NULL AS paused FROM transactional_queue_state WHERE organization_id = ${org}`
                if (state?.paused) return { kind: 'paused' }

                const at = now.toISOString()
                const [row] = await tx`
                    INSERT INTO transactional_messages (
                        organization_id, idempotency_key, content_hash, from_email, recipient, subject, html, text,
                        unsubscribe_url, message_id, expires_at, next_attempt_at, created_at, updated_at
                    ) VALUES (
                        ${org}, ${message.idempotencyKey}, ${message.contentHash}, ${message.fromEmail},
                        ${message.recipient}, ${message.subject}, ${message.html}, ${message.text},
                        ${message.unsubscribeUrl}, ${message.messageId},
                        ${message.expiresAt?.toISOString() ?? null}::timestamptz,
                        ${at}::timestamptz, ${at}::timestamptz, ${at}::timestamptz
                    ) RETURNING id, status`
                return { kind: 'accepted', id: row.id as string, status: row.status as MessageStatus }
            })
        },

        async listEvents(organizationId: string, after: string, limit: number): Promise<TransactionalEvent[]> {
            const rows = await sql`
                SELECT event_seq::text AS cursor, id, idempotency_key, status, last_code, suppressed,
                       bounced_at IS NOT NULL AS bounced, extract(epoch FROM event_at)::float8 * 1000 AS event_at
                FROM transactional_messages
                WHERE organization_id = ${organizationId} AND event_seq > ${after}::bigint
                ORDER BY event_seq LIMIT ${limit}`
            return rows.map((row) => ({
                cursor: row.cursor as string,
                id: row.id as string,
                idempotencyKey: row.idempotency_key as string,
                outcome: (row.bounced ? 'bounced' : row.status) as TransactionalEvent['outcome'],
                code: (row.last_code as string | null) ?? null,
                suppressed: row.suppressed as boolean,
                occurredAt: date(row.event_at)!.toISOString(),
            }))
        },

        /** `sending` for too long: the attempt may have delivered, so it is never sent again. */
        failStuck(organizationId: string, lockedBefore: Date, now: Date): Promise<number> {
            return finalizeWhere(
                sql`organization_id = ${organizationId} AND status = 'sending' AND locked_at < ${lockedBefore.toISOString()}::timestamptz`,
                { status: 'uncertain', code: 'no_answer', response: null },
                now,
            )
        },

        expireDue(organizationId: string, now: Date): Promise<number> {
            const at = now.toISOString()
            return finalizeWhere(
                sql`organization_id = ${organizationId} AND status IN ('queued', 'retry')
                    AND LEAST(coalesce(expires_at, 'infinity'::timestamptz), created_at + interval '24 hours') <= ${at}::timestamptz`,
                { status: 'failed', code: 'expired', response: null },
                now,
            )
        },

        async deleteOlderThan(organizationId: string, createdBefore: Date): Promise<void> {
            await sql`DELETE FROM transactional_messages
                WHERE organization_id = ${organizationId} AND created_at < ${createdBefore.toISOString()}::timestamptz`
        },

        async listDue(organizationId: string, now: Date, limit: number): Promise<DueMessage[]> {
            const rows = await sql`
                SELECT id, recipient FROM transactional_messages
                WHERE organization_id = ${organizationId} AND status IN ('queued', 'retry')
                  AND next_attempt_at <= ${now.toISOString()}::timestamptz
                ORDER BY next_attempt_at, created_at LIMIT ${limit}`
            return rows.map((row) => ({ id: row.id as string, recipient: row.recipient as string }))
        },

        /** Commits `sending` and the attempt BEFORE anything is sent. */
        async claim(organizationId: string, id: string, now: Date): Promise<ClaimedMessage | null> {
            const at = now.toISOString()
            const [row] = await sql`
                WITH due AS (
                    SELECT id, status FROM transactional_messages
                    WHERE id = ${id} AND organization_id = ${organizationId} AND status IN ('queued', 'retry')
                    FOR UPDATE SKIP LOCKED
                )
                UPDATE transactional_messages m
                SET status = 'sending', attempts = m.attempts + 1, locked_at = ${at}::timestamptz, updated_at = ${at}::timestamptz
                FROM due WHERE m.id = due.id
                RETURNING m.id, m.from_email, m.recipient, m.subject, m.html, m.text, m.unsubscribe_url, m.message_id,
                    m.attempts, due.status AS previous_status,
                    extract(epoch FROM LEAST(coalesce(m.expires_at, 'infinity'::timestamptz), m.created_at + interval '24 hours'))::float8 * 1000 AS deadline`
            if (!row) return null
            return {
                id: row.id as string,
                fromEmail: row.from_email as string,
                recipient: row.recipient as string,
                subject: row.subject as string,
                html: row.html as string,
                text: (row.text as string | null) ?? null,
                unsubscribeUrl: row.unsubscribe_url as string,
                messageId: row.message_id as string,
                attempts: row.attempts as number,
                previousStatus: row.previous_status as 'queued' | 'retry',
                deadline: date(row.deadline)!,
            }
        },

        /** Puts a claimed message back without using up the attempt (nothing was sent). */
        async release(id: string, previousStatus: 'queued' | 'retry', now: Date): Promise<void> {
            await sql`UPDATE transactional_messages
                SET status = ${previousStatus}, attempts = attempts - 1, locked_at = NULL, updated_at = ${now.toISOString()}::timestamptz
                WHERE id = ${id} AND status = 'sending'`
        },

        async retry(id: string, nextAttemptAt: Date, code: string, response: string | null, now: Date): Promise<void> {
            await sql`UPDATE transactional_messages
                SET status = 'retry', next_attempt_at = ${nextAttemptAt.toISOString()}::timestamptz,
                    last_code = ${code}, last_response = ${response}, locked_at = NULL, updated_at = ${now.toISOString()}::timestamptz
                WHERE id = ${id} AND status = 'sending'`
        },

        async finish(id: string, outcome: FinalOutcome, now: Date): Promise<void> {
            await finalizeWhere(sql`id = ${id} AND status = 'sending'`, outcome, now)
        },

        isSuppressed(organizationId: string, address: string): Promise<boolean> {
            return isSuppressed(sql, organizationId, address)
        },

        async queueState(organizationId: string): Promise<QueueState> {
            const [row] = await sql`
                SELECT extract(epoch FROM paused_at)::float8 * 1000 AS paused_at, pause_reason,
                       extract(epoch FROM resumed_at)::float8 * 1000 AS resumed_at
                FROM transactional_queue_state WHERE organization_id = ${organizationId}`
            return { pausedAt: date(row?.paused_at), pauseReason: (row?.pause_reason as string) ?? null, resumedAt: date(row?.resumed_at) }
        },

        /** True only for the call that paused it, so one alert goes out. */
        async pause(organizationId: string, reason: string, now: Date): Promise<boolean> {
            const rows = await sql`
                INSERT INTO transactional_queue_state AS s (organization_id, paused_at, pause_reason)
                VALUES (${organizationId}, ${now.toISOString()}::timestamptz, ${reason})
                ON CONFLICT (organization_id) DO UPDATE SET paused_at = excluded.paused_at, pause_reason = excluded.pause_reason
                WHERE s.paused_at IS NULL
                RETURNING organization_id`
            return rows.length > 0
        },

        async resume(organizationId: string, now: Date): Promise<void> {
            await sql`
                INSERT INTO transactional_queue_state (organization_id, resumed_at)
                VALUES (${organizationId}, ${now.toISOString()}::timestamptz)
                ON CONFLICT (organization_id) DO UPDATE SET paused_at = NULL, pause_reason = NULL, resumed_at = excluded.resumed_at`
        },

        /**
         * Newest first: `true` for a permanent refusal. Expired and suppressed-before-send rows
         * never reached a server and do not count.
         */
        async recentOutcomes(organizationId: string, after: Date | null, limit: number): Promise<boolean[]> {
            const rows = await sql`
                SELECT status = 'failed' AS refused FROM transactional_messages
                WHERE organization_id = ${organizationId}
                  AND (status IN ('delivered_to_server', 'uncertain')
                       OR (status = 'failed' AND last_code IN ('policy_refused', 'no_such_user')))
                  AND coalesce(delivered_at, event_at) > ${(after ?? new Date(0)).toISOString()}::timestamptz
                ORDER BY coalesce(delivered_at, event_at) DESC, event_seq DESC LIMIT ${limit}`
            return rows.map((row) => row.refused as boolean)
        },

        async counts(organizationId: string): Promise<Record<string, number>> {
            const rows = await sql`
                SELECT status, count(*)::int AS n FROM transactional_messages
                WHERE organization_id = ${organizationId} GROUP BY status`
            return Object.fromEntries(rows.map((row) => [row.status as string, row.n as number]))
        },

        /**
         * Mail that may be a delivery report, in the sender's native mailbox. Only a mailbox whose
         * owner is still a member of the organization is read (see getNativeMailboxForOrganization).
         * No flag is written.
         */
        async listBounceCandidates(organizationId: string, address: string, since: Date, limit: number): Promise<BounceCandidate[]> {
            const rows = await sql`
                SELECT m.id, m.plain_body, m.attachments::text AS attachments
                FROM mail_messages m
                JOIN mailboxes b ON b.id = m.mailbox_id
                JOIN mail_folders f ON f.id = m.folder_id
                WHERE lower(b.email) = ${address} AND b.is_native
                  AND EXISTS (SELECT 1 FROM organization_users u WHERE u.user_id = b.user_id AND u.organization_id = ${organizationId})
                  AND f.type NOT IN ('sent', 'drafts')
                  AND m.created_at > ${since.toISOString()}::timestamp
                  AND m.attachments::text ~ '(message/rfc822|text/rfc822-headers|message/global)'
                ORDER BY m.created_at DESC LIMIT ${limit}`
            return rows.map((row) => ({
                id: row.id as string,
                plainBody: (row.plain_body as string | null) ?? null,
                attachments: parseAttachments(row.attachments as string | null),
            }))
        },

        /** Idempotent: only the first permanent report of a message changes it. */
        markBounced(organizationId: string, messageId: string, noSuchUser: boolean, response: string | null, now: Date): Promise<boolean> {
            return transaction(async (tx) => {
                const [row] = await tx`
                    SELECT id, recipient FROM transactional_messages
                    WHERE organization_id = ${organizationId} AND message_id = ${messageId}
                      AND bounced_at IS NULL AND status IN ('sending', 'delivered_to_server', 'uncertain')
                    FOR UPDATE`
                if (!row) return false
                const seq = await nextEventSeq(tx)
                const at = now.toISOString()
                await tx`
                    UPDATE transactional_messages SET
                        status = CASE WHEN status = 'sending' THEN 'uncertain' ELSE status END,
                        bounced_at = ${at}::timestamptz, last_code = ${noSuchUser ? 'no_such_user' : 'bounce_permanent'},
                        last_response = ${response}, suppressed = ${noSuchUser},
                        html = NULL, text = NULL, locked_at = NULL,
                        event_seq = ${seq}::bigint, event_at = ${at}::timestamptz, updated_at = ${at}::timestamptz
                    WHERE id = ${row.id}`
                if (noSuchUser) await suppress(tx, organizationId, row.recipient as string)
                return true
            })
        },
    }
}

export type TransactionalStore = ReturnType<typeof createTransactionalStore>
