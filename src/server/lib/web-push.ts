/**
 * Web Push for the webmail PWA: a phone notification when new mail lands in a native INBOX.
 *
 * No schema change, on purpose. Production runs on the owned Postgres, whose backup, restore proof and
 * cutover guards pin the exact table and migration counts (77 / 81, see scripts/ops/xmail-owned-backup.py),
 * so a new table would break the nightly backup until the hosts are updated. Instead:
 *
 * - VAPID keys are DERIVED from the server's encryption secret (OUTLOOK_TOKEN_ENCRYPTION_KEY, or the
 *   XMAIL_DEV_ one in development) with HKDF: every container gets the same pair and nothing is stored.
 *   VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY in env override it. Rotating the secret changes the pair, and every
 *   device must turn notifications on again (the page detects the mismatch and offers it).
 * - Each device subscription is a `user_notifications` row of type `push_subscription` (read = true):
 *   `title` holds the endpoint (the device identity), `metadata` the keys. The bell routes hide that type,
 *   and the per-user cascade in lib/cascade.ts already deletes them with the user.
 *
 * Delivery is best effort and must never affect mail delivery: callers fire and forget, every failure is
 * logged and swallowed.
 */
import crypto from 'node:crypto'
import webpush from 'web-push'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '../../db'
import { mailboxes, userNotifications } from '../../db/schema'
import { jsonbParam } from './jsonb'
import { isWarmupTraffic, warmupMessageIdTokens } from './unified-inbox/warmup-traffic'

/** `user_notifications.type` of a stored device subscription. The bell never lists this type. */
export const PUSH_SUBSCRIPTION_TYPE = 'push_subscription'

export interface VapidKeys {
    publicKey: string
    privateKey: string
    subject: string
}

export interface PushPayload {
    title: string
    body: string
    /** Same-origin path the notification opens. */
    url: string
    /** Notifications with the same tag replace each other instead of stacking. */
    tag: string
}

export interface SendResult {
    sent: number
    removed: number
    failed: number
}

/** 404/410 from the push service: the subscription is gone for good and must be deleted. */
export function isGoneStatus(statusCode: unknown): boolean {
    return statusCode === 404 || statusCode === 410
}

function vapidSubject(): string {
    const configured = process.env.VAPID_SUBJECT?.trim()
    if (configured) return configured
    return `mailto:postmaster@${process.env.MAIL_DOMAIN || 'skale.club'}`
}

const P256_ORDER = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551')

/** Deterministic P-256 key pair from a secret (HKDF-SHA256). Same secret, same pair, on every host. */
export function deriveVapidKeys(secret: string): { publicKey: string; privateKey: string } {
    for (let counter = 0; counter < 16; counter++) {
        const scalar = Buffer.from(crypto.hkdfSync('sha256', secret, 'xmail-web-push', `vapid-p256-v1:${counter}`, 32))
        const value = BigInt(`0x${scalar.toString('hex')}`)
        if (value === 0n || value >= P256_ORDER) continue
        const ecdh = crypto.createECDH('prime256v1')
        ecdh.setPrivateKey(scalar)
        return {
            publicKey: ecdh.getPublicKey().toString('base64url'),
            privateKey: scalar.toString('base64url'),
        }
    }
    throw new Error('Could not derive a VAPID key')
}

let cachedKeys: VapidKeys | null = null

/** Test seam. */
export function resetVapidCache(): void {
    cachedKeys = null
}

/** The VAPID keys, or null when this environment has no secret to derive them from. */
export function getVapidKeys(): VapidKeys | null {
    if (cachedKeys) return cachedKeys
    const envPublic = process.env.VAPID_PUBLIC_KEY?.trim()
    const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim()
    if (envPublic && envPrivate) {
        cachedKeys = { publicKey: envPublic, privateKey: envPrivate, subject: vapidSubject() }
        return cachedKeys
    }
    const secretName = process.env.NODE_ENV === 'development' ? 'XMAIL_DEV_OUTLOOK_TOKEN_ENCRYPTION_KEY' : 'OUTLOOK_TOKEN_ENCRYPTION_KEY'
    const secret = process.env[secretName]
    if (!secret) return null
    cachedKeys = { ...deriveVapidKeys(secret), subject: vapidSubject() }
    return cachedKeys
}

export interface SubscriptionInput {
    endpoint: string
    keys: { p256dh: string; auth: string }
}

interface StoredSubscription {
    id: string
    endpoint: string
    p256dh: string
    auth: string
}

function readStored(row: { id: string; title: string; metadata: unknown }): StoredSubscription | null {
    let meta = row.metadata
    if (typeof meta === 'string') {
        try { meta = JSON.parse(meta) } catch { return null }
    }
    const m = (meta ?? {}) as { p256dh?: unknown; auth?: unknown }
    if (typeof m.p256dh !== 'string' || typeof m.auth !== 'string') return null
    return { id: row.id, endpoint: row.title, p256dh: m.p256dh, auth: m.auth }
}

const subscriptionRow = (endpoint: string) => and(
    eq(userNotifications.type, PUSH_SUBSCRIPTION_TYPE),
    eq(userNotifications.title, endpoint),
)

/**
 * Saves this device's subscription for the user. The endpoint identifies the device, so a row with the
 * same endpoint (an earlier save, or another user who signed in on this device) is replaced.
 */
export async function saveSubscription(userId: string, input: SubscriptionInput, userAgent: string | null): Promise<void> {
    await db.transaction(async (tx) => {
        await tx.delete(userNotifications).where(subscriptionRow(input.endpoint))
        await tx.insert(userNotifications).values({
            userId,
            type: PUSH_SUBSCRIPTION_TYPE,
            title: input.endpoint,
            message: 'Web Push subscription',
            metadata: jsonbParam({
                p256dh: input.keys.p256dh,
                auth: input.keys.auth,
                userAgent: userAgent?.slice(0, 300) ?? null,
            }),
            read: true,
        })
    })
}

/** Removes this device's subscription, only if it belongs to this user. */
export async function deleteSubscription(userId: string, endpoint: string): Promise<void> {
    await db.delete(userNotifications).where(and(subscriptionRow(endpoint), eq(userNotifications.userId, userId)))
}

/** Sends the payload to every device of the user. Gone subscriptions are deleted. Never throws. */
export async function sendToUser(userId: string, payload: PushPayload): Promise<SendResult> {
    const result: SendResult = { sent: 0, removed: 0, failed: 0 }
    try {
        const keys = getVapidKeys()
        if (!keys) return result

        const rows = await db.select({ id: userNotifications.id, title: userNotifications.title, metadata: userNotifications.metadata })
            .from(userNotifications)
            .where(and(eq(userNotifications.userId, userId), eq(userNotifications.type, PUSH_SUBSCRIPTION_TYPE)))
        const subscriptions = rows.map(readStored).filter((row): row is StoredSubscription => row !== null)
        if (subscriptions.length === 0) return result

        const body = JSON.stringify(payload)
        await Promise.all(subscriptions.map(async (subscription) => {
            try {
                await webpush.sendNotification(
                    { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
                    body,
                    {
                        vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
                        TTL: 24 * 60 * 60,
                        urgency: 'high',
                    },
                )
                result.sent++
            } catch (err) {
                const statusCode = (err as { statusCode?: number } | null)?.statusCode
                if (isGoneStatus(statusCode)) {
                    result.removed++
                    await db.delete(userNotifications).where(eq(userNotifications.id, subscription.id))
                } else {
                    result.failed++
                    console.error(`[web-push] send failed status=${statusCode ?? 'n/a'} subscription=${subscription.id}:`, (err as Error)?.message ?? err)
                }
            }
        }))
    } catch (err) {
        console.error('[web-push] sendToUser failed:', err)
    }
    return result
}

// ── New mail in a native INBOX ──────────────────────────────────────────────

export interface NewInboxMessage {
    mailboxId: string
    /** mail_messages.id of the stored row. */
    id: string
    fromName?: string | null
    fromAddress?: string | null
    subject?: string | null
    messageId?: string | null
    inReplyTo?: string | null
    references?: string | string[] | null
}

const MAX_BODY = 160

export function buildNewMailPayload(message: NewInboxMessage): PushPayload {
    const sender = message.fromName?.trim() || message.fromAddress?.trim() || 'New message'
    const subject = message.subject?.trim() || '(no subject)'
    return {
        title: sender,
        body: subject.length > MAX_BODY ? `${subject.slice(0, MAX_BODY - 1)}…` : subject,
        url: `/mail/inbox/${encodeURIComponent(message.id)}?mailbox=${encodeURIComponent(message.mailboxId)}`,
        tag: `mail-${message.id}`,
    }
}

function rowsOf<T>(value: unknown): T[] {
    if (Array.isArray(value)) return value as T[]
    if (value && typeof value === 'object' && 'rows' in value) {
        const rows = (value as { rows?: unknown }).rows
        return Array.isArray(rows) ? rows as T[] : []
    }
    return []
}

const MESH_CACHE_MS = 5 * 60 * 1000
let meshCache: { addresses: Set<string>; loadedAt: number } | null = null

async function loadMeshAddresses(): Promise<Set<string>> {
    if (meshCache && Date.now() - meshCache.loadedAt < MESH_CACHE_MS) return meshCache.addresses
    const rows = rowsOf<{ email: string }>(await db.execute(sql`
        SELECT LOWER(email) AS email FROM email_accounts
        WHERE warmup_source = 'internal' OR warmup_only = true
    `))
    const addresses = new Set(rows.map((row) => row.email))
    meshCache = { addresses, loadedAt: Date.now() }
    return addresses
}

/** Test seam. */
export function resetMeshCache(): void {
    meshCache = null
}

/**
 * Whether this inbound message is warm-up mesh traffic (synthetic mail between our own seed boxes).
 * Same rule the Unified Inbox uses: only a mailbox that is itself in the mesh can receive warm-up,
 * so a working info@ mailbox always notifies.
 */
async function isWarmupDelivery(mailboxEmail: string, message: NewInboxMessage): Promise<boolean> {
    const list = rowsOf<{ warmup_source: string | null; warmup_only: boolean | null }>(await db.execute(sql`
        SELECT warmup_source, warmup_only FROM email_accounts WHERE LOWER(email) = LOWER(${mailboxEmail})
    `))
    if (list.length === 0) return false
    const accountWarmupOnly = list.some((account) => account.warmup_only === true)
    const accountInMesh = accountWarmupOnly || list.some((account) => account.warmup_source === 'internal')
    if (!accountInMesh) return false
    return isWarmupTraffic({
        accountWarmupOnly,
        accountInMesh,
        counterpartAddresses: [message.fromAddress],
        messageIds: warmupMessageIdTokens({
            messageId: message.messageId,
            inReplyTo: message.inReplyTo,
            references: message.references,
        }),
        meshAddresses: await loadMeshAddresses(),
    })
}

/** Notifies the mailbox owner's devices about a message just stored in the INBOX. Never throws. */
export async function notifyNewInboxMessage(message: NewInboxMessage): Promise<SendResult | null> {
    try {
        const mailbox = await db.query.mailboxes.findFirst({
            where: eq(mailboxes.id, message.mailboxId),
            columns: { userId: true, email: true },
        })
        if (!mailbox) return null
        if (await isWarmupDelivery(mailbox.email, message)) return null
        return await sendToUser(mailbox.userId, buildNewMailPayload(message))
    } catch (err) {
        console.error('[web-push] notifyNewInboxMessage failed:', err)
        return null
    }
}
