/**
 * Transactional queue on real PostgreSQL (migration 083): store, router, worker against a fake
 * SMTP server with real DKIM signing, breaker, event cursor and bounces.
 */
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import path from 'node:path'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startFakeSmtp, type FakeSmtp } from '../../../test/fake-smtp'
import {
    applyMigrationFile, assertSafeTestDatabaseUrl, TEST_DATABASE_GUARD_ENV, TEST_DATABASE_URL_ENV,
} from '../../../test/postgres-harness'
import type { TransactionalConfig } from '../../lib/transactional/config'
import { contentHash, newMessageId } from '../../lib/transactional/message'
import { createTransactionalStore, type NewMessage, type TransactionalStore } from '../../lib/transactional/store'

const runGuard = process.env[TEST_DATABASE_GUARD_ENV]
const testDatabaseUrl = process.env[TEST_DATABASE_URL_ENV]

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const dkimTxt = `v=DKIM1; k=rsa; p=${publicKey.replace(/-----[A-Z ]+-----|\s/g, '')}`
const resolver = async () => [[dkimTxt]]

const dkim = vi.hoisted(() => ({ key: null as null | Record<string, string> }))
vi.mock('../../lib/dkim', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../lib/dkim')>(),
    getDkimConfigForEmail: vi.fn(async () => dkim.key),
    toNodemailerDkim: (config: unknown) => config,
}))

const ORG = randomUUID()
const OTHER_ORG = randomUUID()
const USER = randomUUID()
const config: TransactionalConfig = {
    apiKey: 'k'.repeat(40), organizationId: ORG, fromEmail: `avisos@tx-${ORG.slice(0, 8)}.test`,
    fromName: 'Avisos', dailyLimit: 1000,
}

let sql: postgres.Sql
let store: TransactionalStore
let jobs: typeof import('../processTransactional')
let closeApplicationDatabase: (() => Promise<void>) | undefined
let smtp: FakeSmtp
let clock = Date.now()
const now = () => new Date(clock)
const alerts: string[] = []

beforeAll(async () => {
    assertSafeTestDatabaseUrl(testDatabaseUrl, { runGuard })
    const target = { databaseUrl: testDatabaseUrl, runGuard }
    for (const file of ['015_schema_reconciliation.sql', '083_transactional_messages.sql']) {
        await applyMigrationFile(target, path.join(process.cwd(), 'supabase', 'migrations', file))
    }
    // Applying it twice must be harmless.
    await applyMigrationFile(target, path.join(process.cwd(), 'supabase', 'migrations', '083_transactional_messages.sql'))

    process.env.DATABASE_URL = testDatabaseUrl
    process.env.JWT_SECRET ||= 'test'
    delete process.env.SMTP_HOST
    delete process.env.SMTP_USER
    jobs = await import('../processTransactional')
    closeApplicationDatabase = (await import('../../../db')).closeDatabaseConnection
    sql = postgres(testDatabaseUrl!, { max: 5, prepare: false, onnotice: () => { } })
    store = createTransactionalStore(sql)
    // The baseline snapshot has the old server-scoped suppressions table (027/037 shape inline).
    await sql`ALTER TABLE suppressions ADD COLUMN IF NOT EXISTS organization_id uuid`
    await sql`ALTER TABLE suppressions ADD COLUMN IF NOT EXISTS source text`
    await sql`ALTER TABLE suppressions ALTER COLUMN server_id DROP NOT NULL`
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS suppression_org_email_unique ON suppressions (organization_id, email_address)`
    await sql`INSERT INTO users (id, email) VALUES (${USER}, ${`${USER}@u.test`})`
    for (const [id, slug] of [[ORG, 'a'], [OTHER_ORG, 'b']]) {
        await sql`INSERT INTO organizations (id, name, slug, owner_id) VALUES (${id}, 'tx', ${`tx-${slug}-${id}`}, ${USER})`
    }
    smtp = await startFakeSmtp()
})

afterAll(async () => {
    await smtp?.close()
    await sql`DELETE FROM suppressions WHERE organization_id IN ${sql([ORG, OTHER_ORG])}`
    await sql`DELETE FROM organizations WHERE id IN ${sql([ORG, OTHER_ORG])}`
    await sql`DELETE FROM users WHERE id = ${USER}`
    await sql.end({ timeout: 2 })
    await closeApplicationDatabase?.()
})

beforeEach(async () => {
    await sql`DELETE FROM transactional_messages WHERE organization_id IN ${sql([ORG, OTHER_ORG])}`
    await sql`DELETE FROM transactional_queue_state WHERE organization_id = ${ORG}`
    await sql`DELETE FROM suppressions WHERE organization_id IN ${sql([ORG, OTHER_ORG])}`
    dkim.key = { domainName: config.fromEmail.split('@')[1], keySelector: 's1', privateKey }
    smtp.mode = 'ok'
    smtp.messages.length = 0
    smtp.connections = 0
    alerts.length = 0
    clock += 60_000
})

function message(overrides: Partial<NewMessage> = {}): NewMessage {
    const content = {
        recipient: `p-${randomUUID()}@dest.test`, subject: 'Hello', html: '<p>Hi</p>', text: 'Hi',
        unsubscribeUrl: 'https://app.test/u', ...overrides,
    }
    return {
        organizationId: ORG, idempotencyKey: randomUUID(), contentHash: contentHash(content),
        fromEmail: config.fromEmail, messageId: newMessageId(config.fromEmail), expiresAt: null, ...content,
    }
}

async function accept(overrides: Partial<NewMessage> = {}) {
    const input = message(overrides)
    const result = await store.accept(input, config.dailyLimit, now())
    if (result.kind !== 'accepted') throw new Error(result.kind)
    return { ...input, id: result.id }
}

const run = () => jobs.processTransactionalQueue(config, {
    store,
    now,
    sleep: async (ms) => { clock += ms },
    alert: async (title) => { alerts.push(title) },
    lastSendByDomain: new Map(),
    relayOptions: {
        resolver,
        outbound: { port: smtp.port, resolveMx: async () => ['127.0.0.1'], timeouts: { socket: 600 } },
    },
})

const row = async (id: string) => (await sql`SELECT * FROM transactional_messages WHERE id = ${id}`)[0]
const events = () => store.listEvents(ORG, '0', 200)

describe('accepting', () => {
    it('stores one row for two simultaneous requests with one key', async () => {
        const input = message()
        const results = await Promise.all([1, 2].map(() => store.accept(input, 10, now())))
        expect(results.map((r) => r.kind).sort()).toEqual(['accepted', 'duplicate'])
        const [{ n }] = await sql`SELECT count(*)::int AS n FROM transactional_messages WHERE organization_id = ${ORG}`
        expect(n).toBe(1)
    })

    it('does not let parallel requests pass the daily limit', async () => {
        const noon = new Date('2030-01-02T12:00:00Z')
        const results = await Promise.all(Array.from({ length: 6 }, () => store.accept(message(), 3, noon)))
        expect(results.filter((r) => r.kind === 'accepted')).toHaveLength(3)
        const limited = results.find((r) => r.kind === 'limited')
        expect(limited).toMatchObject({ retryAfterSeconds: 12 * 3600 })
        // The limit is per UTC day: a new day starts at midnight, not 24 hours after the last message.
        expect(await store.accept(message(), 3, new Date('2030-01-02T23:59:59Z'))).toMatchObject({ kind: 'limited' })
        expect(await store.accept(message(), 3, new Date('2030-01-03T00:00:00Z'))).toMatchObject({ kind: 'accepted' })
    })

    it('reports conflict, suppression, and duplicates even while paused or over the limit', async () => {
        const first = await accept()
        expect(await store.accept({ ...first, contentHash: 'other' }, 10, now())).toMatchObject({ kind: 'conflict', id: first.id })

        await sql`INSERT INTO suppressions (organization_id, email_address, source, reason)
            VALUES (${ORG}, 'gone@dest.test', 'manual', 'x')`
        expect(await store.accept(message({ recipient: 'gone@dest.test' }), 10, now())).toEqual({ kind: 'suppressed' })

        await store.pause(ORG, 'test', now())
        expect(await store.accept(first, 1, now())).toMatchObject({ kind: 'duplicate', id: first.id })
        expect(await store.accept(message(), 10, now())).toEqual({ kind: 'paused' })
    })
})

describe('worker', () => {
    it('delivers a signed copy, erases the body and publishes one event', async () => {
        const sent = await accept()
        await run()
        expect(smtp.messages).toHaveLength(1)
        expect(smtp.messages[0]).toContain('DKIM-Signature:')
        expect(smtp.messages[0]).toContain(`Message-ID: ${sent.messageId}`)
        expect(await row(sent.id)).toMatchObject({ status: 'delivered_to_server', attempts: 1, html: null, text: null })
        expect(await events()).toEqual([expect.objectContaining({
            id: sent.id, idempotencyKey: sent.idempotencyKey, outcome: 'delivered_to_server', code: null, suppressed: false,
        })])
    })

    it('spaces two sends to one domain by at least 3 seconds', async () => {
        await accept()
        await accept()
        const before = clock
        await run()
        expect(smtp.messages).toHaveLength(2)
        expect(clock - before).toBeGreaterThanOrEqual(3000)
    })

    it('without a DKIM key sends nothing, keeps the attempt, pauses and alerts once', async () => {
        dkim.key = null
        const queued = await accept()
        await run()
        await run()
        expect(smtp.connections).toBe(0)
        expect(await row(queued.id)).toMatchObject({ status: 'queued', attempts: 0 })
        expect(await store.queueState(ORG)).toMatchObject({ pauseReason: 'dkim_missing' })
        expect(alerts).toHaveLength(1)
    })

    it('retries a 4xx with growing gaps and fails it as expired at 24 hours', async () => {
        smtp.mode = 'rcpt451'
        const queued = await accept()
        await run()
        const current = await row(queued.id)
        expect(current).toMatchObject({ status: 'retry', attempts: 1, last_code: 'smtp_451' })
        expect(current.last_response).not.toContain('@')
        clock += 5 * 60_000
        await run()
        expect(await row(queued.id)).toMatchObject({ status: 'retry', attempts: 2 })
        clock += 24 * 3600_000
        await run()
        expect(await row(queued.id)).toMatchObject({ status: 'failed', last_code: 'expired', attempts: 2 })
    })

    it('expires at expiresAt without sending', async () => {
        const queued = await accept({ expiresAt: new Date(clock - 1000) })
        await run()
        expect(smtp.connections).toBe(0)
        expect(await row(queued.id)).toMatchObject({ status: 'failed', last_code: 'expired' })
    })

    it('does not send to an address suppressed after acceptance', async () => {
        const queued = await accept()
        await sql`INSERT INTO suppressions (organization_id, email_address, source, reason)
            VALUES (${ORG}, ${queued.recipient}, 'manual', 'x')`
        await run()
        expect(smtp.connections).toBe(0)
        expect(await events()).toEqual([expect.objectContaining({ outcome: 'failed', code: null, suppressed: true })])
    })

    it('suppresses on 550 5.1.1 and not on another 5xx', async () => {
        smtp.mode = 'rcpt550-nouser'
        const unknown = await accept()
        await run()
        expect(await row(unknown.id)).toMatchObject({ status: 'failed', last_code: 'no_such_user', suppressed: true })
        expect(await store.isSuppressed(ORG, unknown.recipient)).toBe(true)
        expect((await row(unknown.id)).last_response).not.toContain('someone@')

        smtp.mode = 'rcpt550-policy'
        clock += 5000
        const refused = await accept()
        await run()
        expect(await row(refused.id)).toMatchObject({ status: 'failed', last_code: 'policy_refused', suppressed: false })
        expect(await store.isSuppressed(ORG, refused.recipient)).toBe(false)
    })

    it('never resends after no answer, nor a row stuck in sending', async () => {
        smtp.mode = 'silent-after-dot'
        const silent = await accept()
        await run()
        expect(await row(silent.id)).toMatchObject({ status: 'uncertain', last_code: 'no_answer' })
        smtp.mode = 'ok'
        const stuck = await accept()
        await store.claim(ORG, stuck.id, now())
        clock += 11 * 60_000
        await run()
        expect(await row(stuck.id)).toMatchObject({ status: 'uncertain', last_code: 'no_answer' })
        expect(smtp.messages).toHaveLength(1)
    })

    it('deletes rows older than 90 days', async () => {
        const old = await accept()
        clock += 91 * 24 * 3600_000
        await run()
        expect(await row(old.id)).toBeUndefined()
    })

    it('opens the breaker at 100% refusals, sends nothing while paused, and resumes', async () => {
        smtp.mode = 'rcpt550-policy'
        for (let i = 0; i < 7; i++) await accept()
        await run()
        expect(smtp.connections).toBe(5)
        expect(await store.queueState(ORG)).toMatchObject({ pauseReason: 'too_many_refusals' })
        expect(alerts).toHaveLength(1)
        await run()
        expect(smtp.connections).toBe(5)

        smtp.mode = 'ok'
        clock += 1000
        await store.resume(ORG, now())
        clock += 1000
        await run()
        expect(smtp.messages).toHaveLength(2)
        expect((await store.queueState(ORG)).pausedAt).toBeNull()
    })
})

describe('events', () => {
    it('gives strictly growing cursors that commit in order', async () => {
        const rows = []
        for (let i = 0; i < 6; i++) rows.push(await accept())
        for (const r of rows) await store.claim(ORG, r.id, now())
        await Promise.all(rows.map((r) => store.finish(r.id, { status: 'delivered_to_server', code: null, response: null }, now())))
        const all = await events()
        const cursors = all.map((e) => BigInt(e.cursor))
        expect(cursors).toHaveLength(6)
        expect(cursors).toEqual([...cursors].sort((a, b) => (a < b ? -1 : 1)))
        expect(await store.listEvents(ORG, all[3].cursor, 200)).toEqual(all.slice(4))
        expect(await store.listEvents(ORG, '0', 2)).toEqual(all.slice(0, 2))
        expect(await store.listEvents(OTHER_ORG, '0', 200)).toEqual([])
    })

    it('holds a later writer back until the earlier cursor is committed', async () => {
        const [first, second] = [await accept(), await accept()]
        await store.claim(ORG, first.id, now())
        await store.claim(ORG, second.id, now())
        const holder = postgres(testDatabaseUrl!, { max: 1, prepare: false, onnotice: () => { } })
        let finished: Promise<void> | undefined
        await holder.begin(async (transaction) => {
            const tx = transaction as unknown as postgres.Sql
            await tx`SELECT pg_advisory_xact_lock(8317462083)`
            finished = store.finish(second.id, { status: 'failed', code: 'expired', response: null }, now())
            await new Promise((resolve) => setTimeout(resolve, 300))
            expect(await events()).toEqual([])
        })
        await finished
        expect(await events()).toHaveLength(1)
        await holder.end({ timeout: 1 })
    })
})

describe('bounces', () => {
    const mailbox = randomUUID()
    const inbox = randomUUID()

    beforeAll(async () => {
        await sql`INSERT INTO organization_users (organization_id, user_id) VALUES (${ORG}, ${USER})`
        await sql`INSERT INTO mailboxes (id, user_id, email, smtp_host, smtp_username, smtp_password_encrypted,
                imap_host, imap_username, imap_password_encrypted, is_native)
            VALUES (${mailbox}, ${USER}, ${config.fromEmail}, 'x', 'x', 'x', 'x', 'x', 'x', true)`
        await sql`INSERT INTO mail_folders (id, mailbox_id, remote_id, name, type) VALUES (${inbox}, ${mailbox}, 'INBOX', 'Inbox', 'inbox')`
    })

    afterAll(async () => {
        await sql`DELETE FROM mail_messages WHERE mailbox_id = ${mailbox}`
        await sql`DELETE FROM mail_folders WHERE id = ${inbox}`
        await sql`DELETE FROM mailboxes WHERE id = ${mailbox}`
        await sql`DELETE FROM organization_users WHERE user_id = ${USER}`
    })

    it('matches only the returned Message-ID, once, and leaves the mail unread', async () => {
        const target = await accept()
        const bystander = await accept()
        await run()
        const plain = `Could not deliver to ${bystander.recipient}\n\nAction: failed\nStatus: 5.1.1\n`
        const attachments = [{ filename: '', contentType: 'message/rfc822', size: 100, storageKey: 'k1' }]
        await sql`INSERT INTO mail_messages (mailbox_id, folder_id, message_id, plain_body, attachments, has_attachments)
            VALUES (${mailbox}, ${inbox}, ${bystander.messageId}, ${plain}, ${sql.json(attachments)}, true)`
        const storage = { download: async () => Buffer.from(`Message-ID: ${target.messageId}\r\nSubject: x\r\n\r\n`) }
        const deps = () => ({ store, storage, now, seen: new Set<string>() })

        clock = Date.now()
        expect(await jobs.processTransactionalBounces(config, deps())).toBe(1)
        expect(await jobs.processTransactionalBounces(config, deps())).toBe(0)

        expect(await row(target.id)).toMatchObject({ last_code: 'no_such_user', suppressed: true })
        expect((await row(target.id)).bounced_at).not.toBeNull()
        expect(await row(bystander.id)).toMatchObject({ bounced_at: null, suppressed: false })
        expect(await store.isSuppressed(ORG, target.recipient)).toBe(true)
        const all = await events()
        expect(all.at(-1)).toMatchObject({ id: target.id, outcome: 'bounced', code: 'no_such_user', suppressed: true })
        expect(all.filter((e) => e.id === target.id)).toHaveLength(1)
        const [mail] = await sql`SELECT is_read FROM mail_messages WHERE mailbox_id = ${mailbox}`
        expect(mail.is_read).toBe(false)
    })

    it('does nothing when the sender has no native mailbox', async () => {
        const other = { ...config, fromEmail: 'nobody@none.test' }
        expect(await jobs.processTransactionalBounces(other, { store, now, seen: new Set() })).toBe(0)
    })
})
