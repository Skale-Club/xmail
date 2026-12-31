/**
 * /api/transactional — server-to-server transactional e-mail (docs/transactional-mail.md).
 *
 * Its own bearer key, bound by settings to one organization and one sender address, its own rate
 * limiter, fail-closed when unconfigured. Neither the outreach service key nor a user session works
 * here. The /api auth middleware lets this prefix through (lib/api-auth.ts); this router is the only
 * authentication on it.
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { Router, type ErrorRequestHandler, type NextFunction, type Request, type Response } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { resolveTransactionalConfig, type TransactionalConfig } from '../lib/transactional/config'
import { contentHash, newMessageId } from '../lib/transactional/message'
import type { TransactionalStore } from '../lib/transactional/store'

/** Control characters and Unicode line separators: none may reach a header. */
const CONTROL = /[\p{Cc}\u2028\u2029]/u
const oneLine = (max: number) => z.string().min(1).max(max).refine((value) => !CONTROL.test(value))
const body = (max: number) => z.string().min(1).max(max).refine((value) => !value.includes('\u0000'))

const messageSchema = z.object({
    idempotencyKey: oneLine(200),
    // Exactly one bare address.
    to: z.string().max(254).email().refine((value) => !CONTROL.test(value) && !/[\s,;<>"]/.test(value)),
    subject: oneLine(300),
    html: body(200_000),
    text: body(100_000).optional(),
    unsubscribeUrl: oneLine(900).refine((value) => {
        if (/[\s<>]/.test(value) || !value.startsWith('https://')) return false
        try {
            // Printable ASCII only: the header is written as given.
            return Boolean(new URL(value).hostname) && /^[\x21-\x7e]+$/.test(value)
        } catch {
            return false
        }
    }),
    expiresAt: z.string().datetime({ offset: true }).optional(),
}).strict()

const eventsSchema = z.object({
    after: z.string().regex(/^\d{1,18}$/).default('0'),
    limit: z.string().regex(/^\d{1,3}$/).default('100').transform(Number).refine((n) => n >= 1 && n <= 200),
})

export interface TransactionalRouterDeps {
    store: Pick<TransactionalStore, 'accept' | 'listEvents'>
    getConfig?: () => TransactionalConfig | null
    now?: () => Date
    /** Tests turn the limiter off; production keeps it. */
    rateLimitPerMinute?: number | false
}

function invalidFields(error: z.ZodError): string[] {
    // Field names of the schema only: an unknown key is caller text and is never echoed.
    return [...new Set(error.issues.map((issue) => String(issue.path[0] ?? 'body')))]
}

export function createTransactionalRouter(deps: TransactionalRouterDeps): Router {
    const router = Router()
    const getConfig = deps.getConfig ?? (() => resolveTransactionalConfig())
    const now = deps.now ?? (() => new Date())

    if (deps.rateLimitPerMinute !== false) {
        router.use(rateLimit({
            windowMs: 60 * 1000,
            max: deps.rateLimitPerMinute ?? 120,
            standardHeaders: true,
            legacyHeaders: false,
            message: { error: 'rate_limited' },
        }))
    }

    router.use((req: Request, res: Response, next: NextFunction) => {
        const config = getConfig()
        if (!config) return res.status(503).json({ error: 'transactional_disabled' })
        const header = req.headers.authorization
        const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : ''
        const digest = (value: string) => createHash('sha256').update(value).digest()
        if (!token || !timingSafeEqual(digest(token), digest(config.apiKey))) {
            return res.status(401).json({ error: 'invalid_token' })
        }
        res.locals.transactionalConfig = config
        next()
    })

    const handle = (fn: (req: Request, res: Response, config: TransactionalConfig) => Promise<unknown>) =>
        async (req: Request, res: Response) => {
            try {
                await fn(req, res, res.locals.transactionalConfig as TransactionalConfig)
            } catch (error) {
                // A database error message can carry the row: log the SQLSTATE only.
                const code = (error as { code?: unknown })?.code
                console.error(`[transactional] request failed (${typeof code === 'string' ? code : 'unknown'})`)
                res.status(500).json({ error: 'internal_error' })
            }
        }

    router.post('/messages', handle(async (req, res, config) => {
        const parsed = messageSchema.safeParse(req.body)
        if (!parsed.success) return res.status(400).json({ error: 'invalid_request', fields: invalidFields(parsed.error) })
        const input = parsed.data
        const content = {
            recipient: input.to.toLowerCase(),
            subject: input.subject,
            html: input.html,
            text: input.text ?? null,
            unsubscribeUrl: input.unsubscribeUrl,
        }
        const result = await deps.store.accept({
            ...content,
            organizationId: config.organizationId,
            idempotencyKey: input.idempotencyKey,
            contentHash: contentHash(content),
            fromEmail: config.fromEmail,
            messageId: newMessageId(config.fromEmail),
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        }, config.dailyLimit, now())

        switch (result.kind) {
            case 'accepted':
            case 'duplicate':
                return res.status(202).json({ id: result.id, status: result.status, duplicate: result.kind === 'duplicate' })
            case 'conflict':
                return res.status(409).json({ error: 'idempotency_conflict', id: result.id, status: result.status })
            case 'suppressed':
                return res.status(422).json({ error: 'recipient_suppressed' })
            case 'limited':
                res.setHeader('Retry-After', String(result.retryAfterSeconds))
                return res.status(429).json({ error: 'daily_limit_reached' })
            case 'paused':
                return res.status(503).json({ error: 'queue_paused' })
        }
    }))

    router.get('/events', handle(async (req, res, config) => {
        const parsed = eventsSchema.safeParse(req.query)
        if (!parsed.success) return res.status(400).json({ error: 'invalid_request', fields: invalidFields(parsed.error) })
        const { after, limit } = parsed.data
        const events = await deps.store.listEvents(config.organizationId, after, limit)
        res.json({ events, nextCursor: events.length > 0 ? events[events.length - 1].cursor : after })
    }))

    // A body express.json() could not read arrives here as an error.
    const badBody: ErrorRequestHandler = (_error, _req, res, _next) => {
        res.status(400).json({ error: 'invalid_request', fields: ['body'] })
    }
    router.use(badBody)

    return router
}
