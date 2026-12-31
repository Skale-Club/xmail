/**
 * Worker of the transactional queue (docs/transactional-mail.md): sends due messages, applies the
 * circuit breaker, and turns delivery reports into bounces. No address, subject or content is ever
 * logged here.
 */
import { queryClient } from '../../db'
import { runWithLock } from '../lib/cron-lock'
import { invalidateDkimCache } from '../lib/dkim'
import { createLogger } from '../lib/logger'
import { DkimUnavailableError, relayMessage, type RelayOptions } from '../lib/native-send'
import { createObjectStorage, type ObjectStorage } from '../lib/object-storage'
import { INBOX_ATTACHMENTS_BUCKET } from '../../db/schema'
import { SafeSendError, domainOfAddress } from '../lib/outbound-transport'
import { isShuttingDown } from '../lib/shutdown'
import { sendTelegram } from '../lib/telegram'
import { isOriginalPart, isStatusPart, originalMessageId, parsePermanentFailure, type StoredAttachment } from '../lib/transactional/bounce'
import type { TransactionalConfig } from '../lib/transactional/config'
import { SIGNED_HEADERS, breakerTrips, buildMime, classifyFailure, redactResponse, retryDelayMs } from '../lib/transactional/message'
import { createTransactionalStore, type ClaimedMessage, type TransactionalStore } from '../lib/transactional/store'

const log = createLogger('transactional')

export const TRANSACTIONAL_QUEUE_LOCK_NAME = 'transactional-queue-processor'
export const TRANSACTIONAL_BOUNCES_LOCK_NAME = 'transactional-bounces-processor'

const MINUTE_MS = 60_000
/** No new message is claimed after this long into a tick. */
const TICK_BUDGET_MS = 45_000
const STUCK_AFTER_MS = 10 * MINUTE_MS
const RETENTION_MS = 90 * 24 * 60 * MINUTE_MS
export const DOMAIN_SPACING_MS = 3_000
const BOUNCE_WINDOW_MS = 14 * 24 * 60 * MINUTE_MS
const MAX_REPORT_PART_BYTES = 2 * 1024 * 1024

export interface QueueDeps {
    store: TransactionalStore
    now?: () => Date
    sleep?: (ms: number) => Promise<void>
    alert?: (title: string, body: string) => Promise<unknown>
    /** Extra relay options; tests point them at a fake server and resolver. */
    relayOptions?: RelayOptions
    /** Last send per recipient domain, kept between ticks. */
    lastSendByDomain?: Map<string, number>
}

const lastSendByDomain = new Map<string, number>()

export async function processTransactionalQueue(config: TransactionalConfig, deps: QueueDeps): Promise<void> {
    const { store } = deps
    const now = deps.now ?? (() => new Date())
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    const spacing = deps.lastSendByDomain ?? lastSendByDomain
    const org = config.organizationId
    const startedAt = now().getTime()

    // Housekeeping also runs while paused: it sends nothing.
    await store.failStuck(org, new Date(startedAt - STUCK_AFTER_MS), now())
    await store.expireDue(org, now())
    await store.deleteOlderThan(org, new Date(startedAt - RETENTION_MS))

    while (now().getTime() - startedAt < TICK_BUDGET_MS && !isShuttingDown()) {
        if ((await store.queueState(org)).pausedAt) return
        const due = await store.listDue(org, now(), 50)
        if (due.length === 0) return

        const waitFor = (recipient: string) =>
            (spacing.get(domainOfAddress(recipient)) ?? -Infinity) + DOMAIN_SPACING_MS - now().getTime()
        const next = due.find((message) => waitFor(message.recipient) <= 0)
        if (!next) {
            await sleep(Math.min(...due.map((message) => waitFor(message.recipient))))
            continue
        }

        const message = await store.claim(org, next.id, now())
        if (!message) continue
        const keepGoing = await sendOne(config, message, deps, now)
        spacing.set(domainOfAddress(message.recipient), now().getTime())
        if (!keepGoing) return
    }
}

/** False stops the tick. */
async function sendOne(config: TransactionalConfig, message: ClaimedMessage, deps: QueueDeps, now: () => Date): Promise<boolean> {
    const { store } = deps
    const org = config.organizationId

    if (message.deadline.getTime() <= now().getTime()) {
        await store.finish(message.id, { status: 'failed', code: 'expired', response: null }, now())
        return true
    }
    // Suppressed after it was accepted (another message to the same address bounced).
    if (await store.isSuppressed(org, message.recipient)) {
        await store.finish(message.id, { status: 'failed', code: null, response: null, suppressed: true }, now())
        return true
    }

    try {
        let raw: Buffer
        try {
            raw = await buildMime({
                fromName: config.fromName, fromEmail: message.fromEmail, to: message.recipient,
                subject: message.subject, html: message.html, text: message.text,
                unsubscribeUrl: message.unsubscribeUrl, messageId: message.messageId, date: now(),
            })
        } catch {
            throw new SafeSendError(new Error('Could not build the message'), false)
        }
        const result = await relayMessage(message.fromEmail, [message.recipient], raw, {
            ...deps.relayOptions,
            requireDkim: true,
            quiet: true,
            signHeaders: SIGNED_HEADERS,
            outbound: { ...deps.relayOptions?.outbound, safeMx: true },
        })
        await store.finish(message.id, { status: 'delivered_to_server', code: null, response: redactResponse(result?.response) }, now())
        log.info({ action: 'transactional.delivered', id: message.id, attempts: message.attempts }, 'delivered to server')
        return true
    } catch (error) {
        return handleFailure(config, message, error, deps, now)
    }
}

async function handleFailure(
    config: TransactionalConfig,
    message: ClaimedMessage,
    error: unknown,
    deps: QueueDeps,
    now: () => Date,
): Promise<boolean> {
    const { store } = deps
    const org = config.organizationId

    if (error instanceof DkimUnavailableError) {
        await store.release(message.id, message.previousStatus, now())
        // So a key added later is read without a restart.
        invalidateDkimCache(message.fromEmail)
        await pauseAndAlert(config, 'dkim_missing', deps, now)
        return false
    }

    // Anything but the two "nothing was sent" errors keeps bodyStarted unknown, hence uncertain.
    const failure = error instanceof SafeSendError
        ? error
        : (error as Error)?.name === 'NotSentError' ? { bodyStarted: false } : {}
    const outcome = classifyFailure(failure)
    const { responseCode, response } = failure as { responseCode?: number; response?: string }
    const detail = redactResponse(response)
    log.warn(
        { action: 'transactional.send_failed', id: message.id, attempts: message.attempts, outcome: outcome.kind, responseCode },
        'send failed',
    )

    if (outcome.kind === 'uncertain') {
        await store.finish(message.id, { status: 'uncertain', code: 'no_answer', response: detail }, now())
        return true
    }
    if (outcome.kind === 'transient') {
        const nextAttemptAt = new Date(now().getTime() + retryDelayMs(message.attempts))
        // Past the deadline the expiry sweep turns it into `failed` / `expired`.
        await store.retry(message.id, nextAttemptAt, outcome.code, detail, now())
        return true
    }
    await store.finish(message.id, { status: 'failed', code: outcome.code, response: detail, suppressed: outcome.suppressed }, now())
    const { resumedAt } = await store.queueState(org)
    if (breakerTrips(await store.recentOutcomes(org, resumedAt, 100))) {
        await pauseAndAlert(config, 'too_many_refusals', deps, now)
        return false
    }
    return true
}

async function pauseAndAlert(config: TransactionalConfig, reason: string, deps: QueueDeps, now: () => Date): Promise<void> {
    if (!(await deps.store.pause(config.organizationId, reason, now()))) return
    log.error({ action: 'transactional.queue_paused', reason }, 'transactional queue paused')
    await (deps.alert ?? sendTelegram)(
        'Xmail transactional queue paused',
        `Reason: ${reason}. Nothing is sent until "npx tsx scripts/transactional-queue.ts --resume". See docs/transactional-mail.md.`,
    )
}

export interface BounceDeps {
    store: TransactionalStore
    storage?: Pick<ObjectStorage, 'download'>
    now?: () => Date
    /** Reports already handled by this process; reprocessing one is harmless. */
    seen?: Set<string>
}

const seenReports = new Set<string>()

export async function processTransactionalBounces(config: TransactionalConfig, deps: BounceDeps): Promise<number> {
    const now = deps.now ?? (() => new Date())
    const seen = deps.seen ?? seenReports
    const candidates = await deps.store.listBounceCandidates(
        config.organizationId, config.fromEmail, new Date(now().getTime() - BOUNCE_WINDOW_MS), 500,
    )
    const fresh = candidates.filter((candidate) => !seen.has(candidate.id))
    if (fresh.length === 0) return 0
    const storage = deps.storage ?? createObjectStorage()
    let bounced = 0

    for (const candidate of fresh) {
        const attachments = Array.isArray(candidate.attachments) ? (candidate.attachments as StoredAttachment[]) : []
        const read = async (part: StoredAttachment): Promise<string | null> => {
            if (!part.storageKey || (part.size ?? 0) > MAX_REPORT_PART_BYTES) return null
            return (await storage.download(INBOX_ATTACHMENTS_BUCKET, part.storageKey)).toString('utf8')
        }
        try {
            let status = candidate.plainBody ?? ''
            for (const part of attachments.filter(isStatusPart)) status += `\n\n${(await read(part)) ?? ''}`
            const failure = parsePermanentFailure(status)
            if (failure) {
                for (const part of attachments.filter(isOriginalPart)) {
                    const messageId = originalMessageId((await read(part)) ?? '')
                    if (messageId && await deps.store.markBounced(
                        config.organizationId, messageId, failure.noSuchUser, redactResponse(failure.diagnostic), now(),
                    )) bounced += 1
                }
            }
            seen.add(candidate.id)
        } catch {
            // Storage hiccup: left unseen, read again next tick.
            log.warn({ action: 'transactional.bounce_read_failed', mailMessageId: candidate.id }, 'could not read a delivery report')
        }
    }
    if (bounced > 0) log.info({ action: 'transactional.bounced', count: bounced }, 'bounces recorded')
    return bounced
}

export async function runTransactionalQueueWithLock(config: TransactionalConfig): Promise<void> {
    await runWithLock(TRANSACTIONAL_QUEUE_LOCK_NAME, () =>
        processTransactionalQueue(config, { store: createTransactionalStore(queryClient) }),
    // Above the tick budget plus one whole send, so the lock is never released mid-send.
    { timeoutMs: 5 * MINUTE_MS })
}

export async function runTransactionalBouncesWithLock(config: TransactionalConfig): Promise<void> {
    await runWithLock(TRANSACTIONAL_BOUNCES_LOCK_NAME, () =>
        processTransactionalBounces(config, { store: createTransactionalStore(queryClient) }),
    { timeoutMs: 4 * MINUTE_MS })
}
