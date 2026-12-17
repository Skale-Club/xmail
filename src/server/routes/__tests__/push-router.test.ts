import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
// The module's default export wires the real DB-backed deps; keep the DB out of this suite.
vi.mock('../../lib/user-sync', () => ({ getAuthenticatedUserFromRequest: () => null }))
vi.mock('../../lib/web-push', () => ({
    deleteSubscription: vi.fn(),
    getVapidKeys: vi.fn(),
    saveSubscription: vi.fn(),
    sendToUser: vi.fn(),
}))

import { createPushRouter, type PushRouterDeps } from '../push'

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc123'
const KEYS = { p256dh: 'BPkey-p256dh-0123456789', auth: 'auth-0123456' }

let server: Server
let base: string
let deps: PushRouterDeps & {
    saveSubscription: ReturnType<typeof vi.fn>
    deleteSubscription: ReturnType<typeof vi.fn>
    sendToUser: ReturnType<typeof vi.fn>
}

async function start(): Promise<void> {
    const app = express()
    app.use(express.json())
    app.use('/api/push', createPushRouter(deps))
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/push`
}

const call = (method: string, path: string, body?: unknown, user: string | null = 'user-1') =>
    fetch(`${base}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'user-agent': 'test-agent', ...(user ? { 'x-test-user': user } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    })

describe('push router', () => {
    beforeEach(async () => {
        deps = {
            getVapidKeys: () => ({ publicKey: 'PUBLIC', privateKey: 'PRIVATE', subject: 'mailto:x@y.z' }),
            saveSubscription: vi.fn(async () => undefined),
            deleteSubscription: vi.fn(async () => undefined),
            sendToUser: vi.fn(async () => ({ sent: 1, removed: 0, failed: 0 })),
            getUserId: (req) => (req.headers['x-test-user'] as string | undefined) ?? null,
        }
        await start()
    })
    afterEach(async () => { await new Promise((resolve) => server.close(resolve)) })

    it('answers 401 on every route without a signed-in user', async () => {
        for (const [method, path] of [['GET', '/public-key'], ['POST', '/subscriptions'], ['DELETE', '/subscriptions'], ['POST', '/test']] as const) {
            const res = await call(method, path, method === 'GET' ? undefined : {}, null)
            expect(res.status).toBe(401)
        }
        expect(deps.saveSubscription).not.toHaveBeenCalled()
        expect(deps.sendToUser).not.toHaveBeenCalled()
    })

    it('returns the public key, or 503 when push is off', async () => {
        const ok = await call('GET', '/public-key')
        expect(ok.status).toBe(200)
        expect(await ok.json()).toEqual({ publicKey: 'PUBLIC' })

        deps.getVapidKeys = () => null
        const off = await call('GET', '/public-key')
        expect(off.status).toBe(503)
        expect(await off.json()).toEqual({ error: 'push_unavailable' })
    })

    it('saves the subscription for the caller only, with the user agent', async () => {
        const res = await call('POST', '/subscriptions', { endpoint: ENDPOINT, keys: KEYS, expirationTime: null })
        expect(res.status).toBe(201)
        expect(deps.saveSubscription).toHaveBeenCalledWith('user-1', { endpoint: ENDPOINT, keys: KEYS }, 'test-agent')
    })

    it('rejects a malformed subscription or a non-https endpoint', async () => {
        for (const body of [{}, { endpoint: ENDPOINT }, { endpoint: 'http://push.example.com/x', keys: KEYS }, { endpoint: 'not a url', keys: KEYS }, { endpoint: ENDPOINT, keys: { p256dh: 'short', auth: 'x' } }]) {
            const res = await call('POST', '/subscriptions', body)
            expect(res.status).toBe(400)
        }
        expect(deps.saveSubscription).not.toHaveBeenCalled()
    })

    it('answers 503 when the push tables are missing (migration not applied)', async () => {
        deps.saveSubscription.mockRejectedValueOnce(Object.assign(new Error('relation does not exist'), { code: '42P01' }))
        const res = await call('POST', '/subscriptions', { endpoint: ENDPOINT, keys: KEYS })
        expect(res.status).toBe(503)
    })

    it('deletes only the caller\'s own subscription', async () => {
        const res = await call('DELETE', '/subscriptions', { endpoint: ENDPOINT }, 'user-2')
        expect(res.status).toBe(200)
        expect(deps.deleteSubscription).toHaveBeenCalledWith('user-2', ENDPOINT)
    })

    it('sends the test notification to the caller and reports the result', async () => {
        const res = await call('POST', '/test')
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ sent: 1, removed: 0, failed: 0 })
        expect(deps.sendToUser).toHaveBeenCalledWith('user-1', expect.objectContaining({ url: '/mail/inbox', tag: 'push-test' }))
    })
})
