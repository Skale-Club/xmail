/**
 * Web Push subscriptions for the webmail PWA (see lib/web-push.ts).
 *
 *   GET    /api/push/public-key     VAPID public key the browser subscribes with (503 when push is off)
 *   POST   /api/push/subscriptions  save this device's subscription for the signed-in user
 *   DELETE /api/push/subscriptions  remove this device's subscription (only the caller's own)
 *   POST   /api/push/test           send a test notification to the caller's devices
 *
 * Every route acts on the signed-in user only: a subscription is personal and carries no tenant data.
 */
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { getAuthenticatedUserFromRequest } from '../lib/user-sync'
import {
    deleteSubscription,
    getVapidKeys,
    saveSubscription,
    sendToUser,
    type PushPayload,
    type SendResult,
    type SubscriptionInput,
    type VapidKeys,
} from '../lib/web-push'

export interface PushRouterDeps {
    getVapidKeys: () => VapidKeys | null
    saveSubscription: (userId: string, input: SubscriptionInput, userAgent: string | null) => Promise<void>
    deleteSubscription: (userId: string, endpoint: string) => Promise<void>
    sendToUser: (userId: string, payload: PushPayload) => Promise<SendResult>
    getUserId: (req: Request) => string | null
}

const endpointSchema = z.string().url().max(2048).refine((value) => value.startsWith('https://'), 'endpoint must be https')

const subscriptionSchema = z.object({
    endpoint: endpointSchema,
    keys: z.object({
        p256dh: z.string().min(10).max(256),
        auth: z.string().min(8).max(128),
    }),
})

const unsubscribeSchema = z.object({ endpoint: endpointSchema })

export function createPushRouter(deps: PushRouterDeps): Router {
    const router = Router()

    const requireUser = (req: Request, res: Response): string | null => {
        const userId = deps.getUserId(req)
        if (!userId) res.status(401).json({ error: 'Unauthorized' })
        return userId
    }

    const pushUnavailable = (res: Response, err?: unknown) => {
        if (err) console.error('[push] request failed:', err)
        res.status(503).json({ error: 'push_unavailable' })
    }

    router.get('/public-key', async (req, res) => {
        if (!requireUser(req, res)) return
        const keys = deps.getVapidKeys()
        if (!keys) return pushUnavailable(res)
        res.json({ publicKey: keys.publicKey })
    })

    router.post('/subscriptions', async (req, res) => {
        const userId = requireUser(req, res)
        if (!userId) return
        const parsed = subscriptionSchema.safeParse(req.body)
        if (!parsed.success) return res.status(400).json({ error: 'invalid_subscription' })
        try {
            await deps.saveSubscription(userId, parsed.data, req.get('user-agent') ?? null)
            res.status(201).json({ ok: true })
        } catch (err) {
            pushUnavailable(res, err)
        }
    })

    router.delete('/subscriptions', async (req, res) => {
        const userId = requireUser(req, res)
        if (!userId) return
        const parsed = unsubscribeSchema.safeParse(req.body)
        if (!parsed.success) return res.status(400).json({ error: 'invalid_endpoint' })
        try {
            await deps.deleteSubscription(userId, parsed.data.endpoint)
            res.json({ ok: true })
        } catch (err) {
            pushUnavailable(res, err)
        }
    })

    router.post('/test', async (req, res) => {
        const userId = requireUser(req, res)
        if (!userId) return
        const result = await deps.sendToUser(userId, {
            title: 'Notifications are on',
            body: 'You will be notified here when new mail arrives.',
            url: '/mail/inbox',
            tag: 'push-test',
        })
        res.json(result)
    })

    return router
}

export default createPushRouter({
    getVapidKeys,
    saveSubscription,
    deleteSubscription,
    sendToUser,
    getUserId: (req) => getAuthenticatedUserFromRequest(req)?.id ?? null,
})
