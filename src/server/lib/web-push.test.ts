import { beforeEach, describe, expect, it, vi } from 'vitest'

// ── Fakes ───────────────────────────────────────────────────────────────────

const state = vi.hoisted(() => ({
    subscriptions: [] as Array<{ id: string; title: string; metadata: unknown }>,
    mailbox: null as null | { userId: string; email: string },
    accounts: [] as Array<{ warmup_source: string | null; warmup_only: boolean | null }>,
    mesh: [] as Array<{ email: string }>,
    deleted: [] as unknown[],
    inserted: [] as Array<Record<string, unknown>>,
}))

vi.mock('../../db', () => {
    const remove = vi.fn(() => ({ where: async (condition: unknown) => { state.deleted.push(condition) } }))
    const insert = vi.fn(() => ({ values: async (row: Record<string, unknown>) => { state.inserted.push(row) } }))
    const db = {
        query: {
            mailboxes: { findFirst: vi.fn(async () => state.mailbox) },
        },
        select: vi.fn(() => ({ from: () => ({ where: async () => state.subscriptions }) })),
        delete: remove,
        insert,
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<void>) => fn({ delete: remove, insert })),
        // isWarmupDelivery reads email_accounts first, then the mesh set.
        execute: vi.fn(async (query: { queryChunks?: unknown[] }) => {
            const text = JSON.stringify(query?.queryChunks ?? '')
            return text.includes('warmup_source = \'internal\' OR warmup_only') ? state.mesh : state.accounts
        }),
    }
    return { db }
})

const sendNotification = vi.hoisted(() => vi.fn())
vi.mock('web-push', () => ({ default: { sendNotification } }))

import {
    buildNewMailPayload,
    deriveVapidKeys,
    getVapidKeys,
    isGoneStatus,
    notifyNewInboxMessage,
    PUSH_SUBSCRIPTION_TYPE,
    resetMeshCache,
    resetVapidCache,
    saveSubscription,
    sendToUser,
} from './web-push'

beforeEach(() => {
    state.subscriptions = []
    state.mailbox = null
    state.accounts = []
    state.mesh = []
    state.deleted = []
    state.inserted = []
    sendNotification.mockReset()
    sendNotification.mockResolvedValue({ statusCode: 201 })
    resetVapidCache()
    resetMeshCache()
    delete process.env.VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    delete process.env.VAPID_SUBJECT
    process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY = 'test-encryption-secret'
    process.env.MAIL_DOMAIN = 'skale.club'
})

const sub = (id: string) => ({ id, title: `https://push.example.com/${id}`, metadata: { p256dh: 'p256dh-key-xyz', auth: 'auth-key' } })

describe('VAPID keys', () => {
    it('derives a valid P-256 pair from the secret, the same on every call and host', () => {
        const a = deriveVapidKeys('secret-one')
        const publicKey = Buffer.from(a.publicKey, 'base64url')
        expect(publicKey).toHaveLength(65)
        expect(publicKey[0]).toBe(4)
        expect(Buffer.from(a.privateKey, 'base64url')).toHaveLength(32)
        expect(deriveVapidKeys('secret-one')).toEqual(a)
        expect(deriveVapidKeys('secret-two').publicKey).not.toBe(a.publicKey)
    })

    it('uses the encryption secret by default', () => {
        expect(getVapidKeys()).toEqual({ ...deriveVapidKeys('test-encryption-secret'), subject: 'mailto:postmaster@skale.club' })
    })

    it('prefers env keys when both are set', () => {
        process.env.VAPID_PUBLIC_KEY = 'ENV-PUBLIC'
        process.env.VAPID_PRIVATE_KEY = 'ENV-PRIVATE'
        process.env.VAPID_SUBJECT = 'mailto:ops@example.com'
        expect(getVapidKeys()).toEqual({ publicKey: 'ENV-PUBLIC', privateKey: 'ENV-PRIVATE', subject: 'mailto:ops@example.com' })
    })

    it('is unavailable without a secret', () => {
        delete process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY
        expect(getVapidKeys()).toBeNull()
    })
})

describe('saveSubscription', () => {
    it('replaces any row for the same device and stores it as a read push_subscription row', async () => {
        await saveSubscription('user-1', { endpoint: 'https://push.example.com/a', keys: { p256dh: 'p', auth: 'a' } }, 'Safari')
        expect(state.deleted).toHaveLength(1)
        expect(state.inserted).toHaveLength(1)
        expect(state.inserted[0]).toMatchObject({ userId: 'user-1', type: PUSH_SUBSCRIPTION_TYPE, title: 'https://push.example.com/a', read: true })
    })
})

describe('sendToUser', () => {
    it('sends to every device', async () => {
        state.subscriptions = [sub('a'), { ...sub('b'), metadata: JSON.stringify(sub('b').metadata) }]
        const result = await sendToUser('user-1', { title: 't', body: 'b', url: '/mail/inbox', tag: 'x' })
        expect(result).toEqual({ sent: 2, removed: 0, failed: 0 })
        expect(sendNotification).toHaveBeenCalledTimes(2)
        expect(sendNotification.mock.calls[0][0]).toEqual({ endpoint: 'https://push.example.com/a', keys: { p256dh: 'p256dh-key-xyz', auth: 'auth-key' } })
    })

    it('deletes subscriptions the push service reports gone (404/410) and swallows other failures', async () => {
        state.subscriptions = [sub('gone'), sub('broken'), sub('ok')]
        sendNotification.mockImplementation(async (target: { endpoint: string }) => {
            if (target.endpoint.endsWith('/gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 })
            if (target.endpoint.endsWith('/broken')) throw Object.assign(new Error('Boom'), { statusCode: 500 })
            return { statusCode: 201 }
        })
        const result = await sendToUser('user-1', { title: 't', body: 'b', url: '/mail/inbox', tag: 'x' })
        expect(result).toEqual({ sent: 1, removed: 1, failed: 1 })
        expect(state.deleted).toHaveLength(1)
    })

    it('does nothing, without throwing, when there are no keys or the database fails', async () => {
        state.subscriptions = [sub('a')]
        delete process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY
        expect(await sendToUser('user-1', { title: 't', body: 'b', url: '/', tag: 'x' })).toEqual({ sent: 0, removed: 0, failed: 0 })

        process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY = 'test-encryption-secret'
        const { db } = await import('../../db')
        vi.mocked(db.select).mockImplementationOnce(() => { throw new Error('db down') })
        expect(await sendToUser('user-1', { title: 't', body: 'b', url: '/', tag: 'x' })).toEqual({ sent: 0, removed: 0, failed: 0 })
        expect(sendNotification).not.toHaveBeenCalled()
    })
})

describe('buildNewMailPayload', () => {
    it('uses the sender name, then the address, and links to the message in its mailbox', () => {
        expect(buildNewMailPayload({ mailboxId: 'mb 1', id: 'm1', fromName: 'Ana', fromAddress: 'ana@x.com', subject: 'Hi' })).toEqual({
            title: 'Ana', body: 'Hi', url: '/mail/inbox/m1?mailbox=mb%201', tag: 'mail-m1',
        })
        expect(buildNewMailPayload({ mailboxId: 'mb', id: 'm2', fromAddress: 'ana@x.com' }).title).toBe('ana@x.com')
        expect(buildNewMailPayload({ mailboxId: 'mb', id: 'm2' }).body).toBe('(no subject)')
        expect(buildNewMailPayload({ mailboxId: 'mb', id: 'm3', subject: 'x'.repeat(400) }).body.length).toBe(160)
    })

    it('recognizes gone statuses', () => {
        expect(isGoneStatus(404)).toBe(true)
        expect(isGoneStatus(410)).toBe(true)
        expect(isGoneStatus(500)).toBe(false)
        expect(isGoneStatus(undefined)).toBe(false)
    })
})

describe('notifyNewInboxMessage', () => {
    const message = { mailboxId: 'mb', id: 'm1', fromName: 'Ana', fromAddress: 'ana@client.com', subject: 'Quote', messageId: '<abc@client.com>' }

    it('notifies the mailbox owner for a working mailbox (info@ is never warm-up)', async () => {
        state.mailbox = { userId: 'user-1', email: 'info@skale.club' }
        state.accounts = [{ warmup_source: 'none', warmup_only: false }]
        state.subscriptions = [sub('a')]
        expect(await notifyNewInboxMessage(message)).toEqual({ sent: 1, removed: 0, failed: 0 })
    })

    it('skips a warm-up-only seed mailbox', async () => {
        state.mailbox = { userId: 'user-1', email: 'contato@skale.club' }
        state.accounts = [{ warmup_source: 'internal', warmup_only: true }]
        state.subscriptions = [sub('a')]
        expect(await notifyNewInboxMessage(message)).toBeNull()
        expect(sendNotification).not.toHaveBeenCalled()
    })

    it('skips mesh traffic into a mesh sender, but still notifies a real reply there', async () => {
        state.mailbox = { userId: 'user-1', email: 'vanildo@tryskaleclub.com' }
        state.accounts = [{ warmup_source: 'internal', warmup_only: false }]
        state.mesh = [{ email: 'agenda@skale.club' }]
        state.subscriptions = [sub('a')]

        expect(await notifyNewInboxMessage({ ...message, fromAddress: 'agenda@skale.club' })).toBeNull()
        expect(await notifyNewInboxMessage({ ...message, fromAddress: 'x@y.com', messageId: '<w.12345678-1234-1234-1234-123456789abc@skale.club>' })).toBeNull()
        expect(await notifyNewInboxMessage(message)).toEqual({ sent: 1, removed: 0, failed: 0 })
    })

    it('returns null for an unknown mailbox', async () => {
        expect(await notifyNewInboxMessage(message)).toBeNull()
    })
})
