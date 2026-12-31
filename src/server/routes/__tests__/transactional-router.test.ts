/** Router and /api auth of the transactional route, with an in-memory store. */
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import express from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiAuthMiddleware } from '../../lib/api-auth'
import { resolveTransactionalConfig } from '../../lib/transactional/config'
import { createTransactionalRouter, type TransactionalRouterDeps } from '../transactional'

vi.mock('../../../db', () => ({ db: {}, queryClient: {}, jobQueryClient: {} }))

vi.mock('../../lib/auth-cache', () => ({
    resolveUserFromToken: vi.fn(async () => ({ user: null, error: 'Invalid or expired token' })),
}))

const KEY = 'transactional-key-'.padEnd(40, 'x')
const SERVICE_KEY = 'outreach-service-key-'.padEnd(40, 'y')
const ENV = {
    XMAIL_TRANSACTIONAL_API_KEY: KEY,
    XMAIL_TRANSACTIONAL_ORG_ID: '2102cc00-0000-4000-8000-0000000000b1',
    XMAIL_TRANSACTIONAL_FROM_EMAIL: 'avisos@sender.test',
}
const MESSAGE = {
    idempotencyKey: 'event-1',
    to: 'Person@Dest.test',
    subject: 'Hello',
    html: '<p>Hi</p>',
    text: 'Hi',
    unsubscribeUrl: 'https://app.test/u/1',
}

let server: Server
afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())))

async function start(
    env: Record<string, string> = ENV,
    accept: TransactionalRouterDeps['store']['accept'] = async () => ({ kind: 'accepted', id: 'id-1', status: 'queued' }),
) {
    const store = { accept: vi.fn(accept), listEvents: vi.fn(async () => []) }
    const app = express()
    app.use(express.json())
    app.use(createApiAuthMiddleware())
    app.use('/api/transactional', createTransactionalRouter({
        store, getConfig: () => resolveTransactionalConfig(env), rateLimitPerMinute: false,
    }))
    app.post('/api/outreach/leads', (_req, res) => res.json({ reached: true }))
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const call = async (path: string, init: { key?: string | null; body?: unknown; headers?: Record<string, string> } = {}) => {
        const key = init.key === undefined ? KEY : init.key
        const response = await fetch(`${base}${path}`, {
            method: init.body === undefined ? 'GET' : 'POST',
            headers: {
                'content-type': 'application/json',
                ...(key ? { authorization: `Bearer ${key}` } : {}),
                ...init.headers,
            },
            body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
        })
        return { status: response.status, body: await response.json() as any, headers: response.headers }
    }
    return { call, store }
}

const post = (body: unknown = MESSAGE, key?: string | null) => ({ body, key })

describe('transactional router', () => {
    it.each([
        ['no settings', {}],
        ['partial settings', { XMAIL_TRANSACTIONAL_API_KEY: KEY }],
    ])('is closed with %s', async (_name, env) => {
        const { call, store } = await start(env as Record<string, string>)
        await expect(call('/api/transactional/messages', post())).resolves.toMatchObject({
            status: 503, body: { error: 'transactional_disabled' },
        })
        expect((await call('/api/transactional/events')).status).toBe(503)
        expect(store.accept).not.toHaveBeenCalled()
    })

    it('refuses no key, a wrong key and the outreach service key', async () => {
        vi.stubEnv('OUTREACH_SERVICE_API_KEY', SERVICE_KEY)
        const { call, store } = await start()
        for (const key of [null, 'wrong', `${KEY}x`, SERVICE_KEY]) {
            await expect(call('/api/transactional/messages', post(MESSAGE, key))).resolves.toMatchObject({
                status: 401, body: { error: 'invalid_token' },
            })
        }
        const viaHeader = await call('/api/transactional/messages', { body: MESSAGE, key: null, headers: { 'x-service-key': SERVICE_KEY } })
        expect(viaHeader.status).toBe(401)
        expect(store.accept).not.toHaveBeenCalled()
        vi.unstubAllEnvs()
    })

    it('has a key that opens nothing under /api/outreach', async () => {
        const { call } = await start()
        const result = await call('/api/outreach/leads', { body: {} })
        expect(result.status).toBe(401)
        expect(result.body.reached).toBeUndefined()
    })

    it('accepts and hands the store normalised, server-bound values', async () => {
        const { call, store } = await start()
        await expect(call('/api/transactional/messages', post())).resolves.toMatchObject({
            status: 202, body: { id: 'id-1', status: 'queued', duplicate: false },
        })
        const [message, limit] = store.accept.mock.calls[0]
        expect(message).toMatchObject({
            organizationId: ENV.XMAIL_TRANSACTIONAL_ORG_ID, fromEmail: 'avisos@sender.test', recipient: 'person@dest.test',
        })
        expect(message.messageId).toMatch(/^<[0-9a-f-]{36}@sender\.test>$/)
        expect(limit).toBe(30)
    })

    it.each([
        ['subject', 'Hello\r\nBcc: x@y.test'],
        ['subject', 'Hello\u2028x'],
        ['to', 'a@dest.test\r\nBcc: x@y.test'],
        ['to', 'a@dest.test,b@dest.test'],
        ['to', 'A <a@dest.test>'],
        ['unsubscribeUrl', 'https://app.test/u\r\nX-Injected: 1'],
        ['unsubscribeUrl', 'http://app.test/u'],
        ['unsubscribeUrl', 'https://app.test/u>, <mailto:x@y.test'],
        ['html', 'a\u0000b'],
        ['idempotencyKey', ''],
        ['expiresAt', 'tomorrow'],
    ])('refuses a bad %s without echoing it: %j', async (field, value) => {
        const { call, store } = await start()
        const result = await call('/api/transactional/messages', post({ ...MESSAGE, [field]: value }))
        expect(result).toMatchObject({ status: 400, body: { error: 'invalid_request', fields: [field] } })
        expect(store.accept).not.toHaveBeenCalled()
    })

    it('refuses unknown fields and unreadable bodies', async () => {
        const { call } = await start()
        const unknown = await call('/api/transactional/messages', post({ ...MESSAGE, from: 'evil@x.test' }))
        expect(unknown).toMatchObject({ status: 400, body: { fields: ['body'] } })
        expect((await call('/api/transactional/messages', post('[1]'))).status).toBe(400)
    })

    it.each([
        [{ kind: 'duplicate', id: 'i', status: 'sending' }, 202, { id: 'i', status: 'sending', duplicate: true }],
        [{ kind: 'conflict', id: 'i', status: 'queued' }, 409, { error: 'idempotency_conflict', id: 'i', status: 'queued' }],
        [{ kind: 'suppressed' }, 422, { error: 'recipient_suppressed' }],
        [{ kind: 'limited', retryAfterSeconds: 90 }, 429, { error: 'daily_limit_reached' }],
        [{ kind: 'paused' }, 503, { error: 'queue_paused' }],
    ] as const)('answers %o', async (result, status, body) => {
        const { call } = await start(ENV, async () => result)
        const response = await call('/api/transactional/messages', post())
        expect(response).toMatchObject({ status, body })
        if (status === 429) expect(response.headers.get('retry-after')).toBe('90')
    })

    it('never leaks a store error', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        const { call } = await start(ENV, async () => { throw new Error('row (person@dest.test) violates') })
        await expect(call('/api/transactional/messages', post())).resolves.toMatchObject({
            status: 500, body: { error: 'internal_error' },
        })
        expect(JSON.stringify(log.mock.calls)).not.toContain('dest.test')
    })

    it('validates the event query and keeps the cursor when nothing is new', async () => {
        const { call, store } = await start()
        await expect(call('/api/transactional/events?after=12')).resolves.toMatchObject({
            status: 200, body: { events: [], nextCursor: '12' },
        })
        expect(store.listEvents).toHaveBeenCalledWith(ENV.XMAIL_TRANSACTIONAL_ORG_ID, '12', 100)
        for (const query of ['after=-1', 'after=abc', 'limit=0', 'limit=201']) {
            expect((await call(`/api/transactional/events?${query}`)).status).toBe(400)
        }
    })
})
