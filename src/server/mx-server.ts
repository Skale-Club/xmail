/**
 * Inbound MX receiver.
 *
 * Listens on MX_PORT (default 25 in prod, 2525 in dev) for unauthenticated
 * inbound mail from the public internet. Only accepts recipients that are:
 *   - local native mailbox users (stored in the DB, delivered to INBOX), or
 *   - recipients matched by an org's inbound route (processed via route-matcher).
 *
 * All other recipients are rejected at RCPT TO. This prevents this server
 * from being used as an open relay.
 *
 * Started with the rest of the embedded mail servers unless
 * ENABLE_MAIL_SERVER=false is set.
 */

import { SMTPServer } from 'smtp-server'
import { v4 as uuidv4 } from 'uuid'
import { randomUUID } from 'node:crypto'
import { db } from '../db'
import { mailboxes, mailFolders, mailMessages, INBOX_ATTACHMENTS_BUCKET } from '../db/schema'
import { eq, and } from 'drizzle-orm'
import { parseRawEmail } from './lib/mail'
import { findLocalUser } from './lib/native-mail'
import { processInboundEmail, deliverViaRoutes } from './lib/route-matcher'
import { getMailTLSOptions } from './lib/mail-tls'
import { emitFolderChange } from './lib/mail-events'
import { allocateNextUid, recomputeFolderCounts } from './lib/folder-counts'
import { notifyNewInboxMessage } from './lib/web-push'
import { verifyInbound, sealWithAuthHeader } from './lib/mail-auth'
import {
    checkConnectRate,
    isSpamhausListed,
    shouldGreylist,
    isOwnMeshSender,
    isOwnHostIp,
    hasValidFromHeader,
    isDateTooOld,
} from './lib/mx-guard'
import { jsonbParam } from './lib/jsonb'
import { sanitizeAttachmentFilename } from './lib/inbox-attachments'
import { createObjectStorage } from './lib/object-storage'

/**
 * Uploads inbound attachment bytes under a key scoped to the receiving mailbox
 * (`mail-attachments/<mailboxId>/<groupId>/<index>-<filename>`) and returns the metadata
 * shape stored in `mail_messages.attachments`. A per-attachment failure never blocks
 * delivery of the message itself — inbound mail must never be dropped because object
 * storage hiccuped; the attachment simply carries no `storageKey` and is undownloadable.
 */
async function persistInboundAttachments(
    mailboxId: string,
    groupId: string,
    attachments: Awaited<ReturnType<typeof parseRawEmail>>['attachments'],
    logTag: string,
): Promise<Array<{ filename: string; contentType: string; size: number; storageKey?: string }>> {
    if (attachments.length === 0) return []
    const storage = createObjectStorage()
    return Promise.all(attachments.map(async (attachment, index) => {
        const base = { filename: attachment.filename, contentType: attachment.contentType, size: attachment.size }
        try {
            const filename = sanitizeAttachmentFilename(attachment.filename || `attachment-${index}`)
            const storageKey = `mail-attachments/${mailboxId}/${groupId}/${index}-${filename}`
            await storage.upload(INBOX_ATTACHMENTS_BUCKET, storageKey, attachment.content, attachment.contentType || 'application/octet-stream', { upsert: true })
            return { ...base, storageKey }
        } catch (err) {
            console.error(`${logTag} Failed to persist attachment "${attachment.filename}":`, err)
            return base
        }
    }))
}

async function findLocalNativeMailbox(recipient: string, userId: string) {
    return db.query.mailboxes.findFirst({
        where: and(
            eq(mailboxes.email, recipient.toLowerCase()),
            eq(mailboxes.userId, userId),
            eq(mailboxes.isNative, true),
        ),
    })
}

async function hasDeliveredFromSender(mailboxId: string, sender: string): Promise<boolean> {
    const normalizedSender = sender.trim().toLowerCase()
    if (!normalizedSender || !normalizedSender.includes('@')) return false

    const existing = await db.query.mailMessages.findFirst({
        where: and(
            eq(mailMessages.mailboxId, mailboxId),
            eq(mailMessages.fromAddress, normalizedSender),
        ),
        columns: { id: true },
    })

    return !!existing
}

function smtpError(message: string, responseCode: number): Error {
    const err = new Error(message) as Error & { responseCode?: number }
    err.responseCode = responseCode
    return err
}

async function storeInbound(
    mailboxId: string,
    parsed: Awaited<ReturnType<typeof parseRawEmail>>,
    opts: { isSpam?: boolean } = {},
) {
    const targetType = opts.isSpam ? 'spam' : 'inbox'
    const folder = await db.query.mailFolders.findFirst({
        where: and(
            eq(mailFolders.mailboxId, mailboxId),
            eq(mailFolders.type, targetType),
        ),
    })
    if (!folder) {
        console.error(`[MX] ${targetType.toUpperCase()} folder not found for mailbox ${mailboxId}`)
        return
    }

    const messageId = parsed.messageId || `<${uuidv4()}@skaleclub.mail>`
    const assignedUid = await allocateNextUid(folder.id)
    // Server-generated grouping id for the attachment storage path — parsed.messageId
    // comes from attacker-controlled inbound headers and must never be used as one.
    const attachmentGroupId = randomUUID()
    const storedAttachments = await persistInboundAttachments(mailboxId, attachmentGroupId, parsed.attachments, '[MX]')

    const inserted = await db.insert(mailMessages).values({
        mailboxId,
        folderId: folder.id,
        messageId,
        inReplyTo: parsed.inReplyTo,
        references: parsed.references,
        subject: parsed.subject,
        fromAddress: parsed.from.address,
        fromName: parsed.from.name,
        // jsonbParam em toda coluna jsonb: sem o cast via text o pooler codifica o valor uma
        // segunda vez e a coluna guarda uma STRING JSON. O ORM desfaz na leitura, então nada
        // aparenta quebrar — mas todo operador jsonb do servidor passa a ver um escalar opaco.
        // Ver lib/jsonb.ts.
        toAddresses: jsonbParam(parsed.to ?? []),
        ccAddresses: jsonbParam(parsed.cc ?? []),
        bccAddresses: jsonbParam(parsed.bcc ?? []),
        plainBody: parsed.plainBody,
        htmlBody: parsed.htmlBody,
        headers: jsonbParam(parsed.headers ?? {}),
        hasAttachments: parsed.hasAttachments,
        attachments: jsonbParam(storedAttachments),
        isRead: false,
        isDraft: false,
        remoteUid: assignedUid,
        remoteDate: parsed.date,
        receivedAt: parsed.date || new Date(),
    }).onConflictDoNothing().returning({ id: mailMessages.id })

    await recomputeFolderCounts(folder.id)
    emitFolderChange({ folderId: folder.id, mailboxId, kind: 'new' })

    // Phone notification (Web Push) for new INBOX mail only: never for spam, and never for a row
    // the unique index dropped as a duplicate. Fire and forget: push must not delay or fail delivery.
    const insertedId = inserted[0]?.id
    if (targetType === 'inbox' && insertedId) {
        void notifyNewInboxMessage({
            mailboxId,
            id: insertedId,
            fromName: parsed.from.name,
            fromAddress: parsed.from.address,
            subject: parsed.subject,
            messageId,
            inReplyTo: parsed.inReplyTo,
            references: parsed.references,
        })
    }
}

export function createMXServer() {
    const port = parseInt(process.env.MX_PORT || (process.env.NODE_ENV === 'production' ? '25' : '2525'))
    const tlsOpts = getMailTLSOptions()

    const server = new SMTPServer({
        name: process.env.MAIL_DOMAIN || 'skaleclub.mail',
        banner: `${process.env.MAIL_DOMAIN || 'skaleclub.mail'} ESMTP`,
        authOptional: true,
        hidePIPELINING: false,
        hideSTARTTLS: !tlsOpts,
        key: tlsOpts?.key,
        cert: tlsOpts?.cert,
        size: 25 * 1024 * 1024,
        maxClients: 200,
        disableReverseLookup: false,

        async onConnect(session, callback) {
            const ip = session.remoteAddress || 'unknown'

            // Our own warm-up mesh routes between our own inboxes, all pointed at this same MX —
            // a drained post-restart backlog can open connections faster than the rate limit
            // allows, rate-limiting ourselves (measured: 838 of 840 "Invalid greeting" errors in
            // one 2026-09-02 burst). See isOwnHostIp in mx-guard.ts for the exemption signals and
            // the trade-off (this removes a DoS guard for our own apparent IP; Spamhaus,
            // greylisting for anyone else, and SPF/DKIM/DMARC at DATA still stand).
            if (isOwnHostIp(ip)) {
                console.log(`[MX] Own-host connection exempted from connect-rate limit: ip=${ip}`)
            } else if (!checkConnectRate(ip)) {
                console.log(`[MX] Rate-limited: ${ip}`)
                return callback(smtpError('4.7.0 Too many connections from your IP', 421))
            }

            if (await isSpamhausListed(ip)) {
                console.log(`[MX] Spamhaus-listed IP rejected: ${ip}`)
                return callback(smtpError('5.7.1 Blacklisted by Spamhaus', 554))
            }

            callback()
        },

        async onRcptTo(address, session, callback) {
            const rcpt = address.address
            const ip = session.remoteAddress || 'unknown'
            const from = session.envelope.mailFrom ? session.envelope.mailFrom.address : ''

            try {
                const localUser = await findLocalUser(rcpt)
                let hasRoute: true | false | 'reject' = false
                let localMailboxId: string | null = null

                if (localUser) {
                    const companion = await findLocalNativeMailbox(rcpt, localUser.userId)
                    if (!companion) {
                        console.error(`[MX] Local user has no native mailbox: ${rcpt}`)
                        return callback(smtpError('4.2.1 Mailbox not provisioned; please retry later', 451))
                    }
                    if (!companion.isActive) {
                        return callback(smtpError('5.2.1 Mailbox disabled', 550))
                    }
                    localMailboxId = companion.id
                    hasRoute = true
                } else {
                    hasRoute = await (async () => {
                        const r = await processInboundEmail(rcpt)
                        if (r.action === 'reject') return 'reject' as const
                        return r.action !== 'none' && r.routes.length > 0
                    })()
                }

                if (hasRoute === 'reject') {
                    return callback(smtpError('5.1.1 Recipient rejected by policy', 550))
                }
                if (!hasRoute) {
                    return callback(smtpError('5.1.1 User unknown in virtual mailbox table', 550))
                }

                if (localMailboxId && await hasDeliveredFromSender(localMailboxId, from)) {
                    return callback()
                }

                // Our own warm-up mesh sends between our own verified inboxes, all routing back
                // to this same MX — without this, the mesh greylists itself. See isOwnMeshSender
                // for why this checks an exact email_accounts match rather than domain ownership.
                if (await isOwnMeshSender(from)) {
                    console.log(`[MX] Own-mesh sender exempted from greylist: ip=${ip} from=${from} to=${rcpt}`)
                    return callback()
                }

                // Greylist new sender/recipient pairs. Legit MTAs retry; most bots don't.
                if (await shouldGreylist(ip, from, rcpt)) {
                    console.log(`[MX] Greylisted: ${ip} ${from} -> ${rcpt}`)
                    return callback(smtpError('4.7.1 Greylisted; please retry in 5 minutes', 451))
                }

                callback()
            } catch (err) {
                console.error('[MX] onRcptTo error:', err)
                callback(smtpError('4.3.0 Temporary failure', 451))
            }
        },

        onData(stream, session, callback) {
            const chunks: Buffer[] = []
            let totalSize = 0
            stream.on('data', (chunk: Buffer) => {
                totalSize += chunk.length
                chunks.push(chunk)
            })
            stream.on('end', async () => {
                const raw = Buffer.concat(chunks)
                try {
                    // Authenticate (SPF/DKIM/DMARC) before any header parsing
                    const ip = session.remoteAddress || '0.0.0.0'
                    const helo = session.hostNameAppearsAs || 'unknown'
                    const sender = session.envelope.mailFrom ? session.envelope.mailFrom.address : ''
                    const rcpts = session.envelope.rcptTo.map(r => r.address)

                    // verifyInbound never returns null — a verification error resolves to a
                    // synthetic quarantine outcome instead (see mail-auth.ts), so this always
                    // has a verdict and a header to seal the message with.
                    const auth = await verifyInbound(raw, { ip, helo, sender, recipients: rcpts })

                    if (auth.verdict === 'reject') {
                        console.log(`[MX] AUTH REJECT ${sender} -> ${rcpts.join(',')}: ${auth.reason}`)
                        return callback(smtpError('5.7.1 DMARC policy violation', 550))
                    }

                    const sealed = sealWithAuthHeader(raw, auth.headers)
                    const isSpam = auth.verdict === 'quarantine'

                    const parsed = await parseRawEmail(sealed)

                    // Basic header sanity
                    if (!hasValidFromHeader(parsed)) {
                        return callback(smtpError('5.6.0 Missing or invalid From header', 550))
                    }
                    if (isDateTooOld(parsed)) {
                        return callback(smtpError('5.6.0 Message Date header older than 30 days', 550))
                    }

                    for (const rcpt of rcpts) {
                        const localUser = await findLocalUser(rcpt)
                        if (localUser) {
                            const companion = await findLocalNativeMailbox(rcpt, localUser.userId)
                            if (!companion) {
                                console.error(`[MX] Accepted local recipient has no native mailbox: ${rcpt}`)
                                throw new Error(`Mailbox not provisioned for ${rcpt}`)
                            }
                            if (!companion.isActive) {
                                throw new Error(`Accepted recipient became disabled during delivery: ${rcpt}`)
                            }
                            if (companion) {
                                await storeInbound(companion.id, parsed, { isSpam })
                                const tag = isSpam ? 'SPAM' : 'INBOX'
                                console.log(`[MX] Delivered to ${tag}: ${rcpt} (${totalSize}B) spf=${auth.spfPass} dkim=${auth.dkimPass} dmarc=${auth.dmarcPass}`)
                            }
                            continue
                        }

                        const routing = await processInboundEmail(rcpt)
                        if (routing.action !== 'none' && routing.routes.length > 0 && routing.organizationId) {
                            await deliverViaRoutes(rcpt, sealed, routing.routes, routing.organizationId)
                            console.log(`[MX] Routed: ${rcpt}`)
                        }
                    }

                    callback()
                } catch (err) {
                    console.error('[MX] Processing error:', err)
                    callback(smtpError('4.3.0 Temporary failure, try again later', 451))
                }
            })
            stream.on('error', (err: Error) => {
                console.error('[MX] Stream error:', err)
                callback(err)
            })
        },
    })

    server.on('error', (err: Error) => {
        console.error('[MX] Server error:', err.message)
    })

    // Certificates can be renewed on disk (e.g. Let's Encrypt) without a restart.
    // getMailTLSOptions() already reloads the bytes when the file's mtime changes,
    // throttled to once per 60s (see mail-tls.ts) — polling it on that same cadence and
    // pushing any change into the running smtp-server via updateSecureContext() (its
    // supported way to rotate TLS material — see @types/smtp-server) means existing
    // connections are unaffected and only NEW TLS handshakes see the renewed cert. Only
    // set up when TLS was available at boot: hideSTARTTLS is fixed at construction, so a
    // server that started with no cert never offers STARTTLS regardless of this interval.
    let tlsRotationInterval: NodeJS.Timeout | null = null
    if (tlsOpts) {
        tlsRotationInterval = setInterval(() => {
            const latest = getMailTLSOptions()
            if (latest) {
                server.updateSecureContext({ key: latest.key, cert: latest.cert })
            }
        }, 60_000)
        tlsRotationInterval.unref()
    }

    return {
        start() {
            server.listen(port, '0.0.0.0', () => {
                const mode = tlsOpts ? 'plaintext + STARTTLS' : 'plaintext only (dev)'
                console.log(`[MX] Inbound MX receiver listening on port ${port} — ${mode}`)
            })
        },
        close(): Promise<void> {
            if (tlsRotationInterval) clearInterval(tlsRotationInterval)
            return new Promise((resolve) => server.close(() => resolve()))
        },
    }
}
