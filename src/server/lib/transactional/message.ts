/** Pure parts of the queue: normalisation, MIME, outcome classification, redaction. */
import { createHash, randomUUID } from 'node:crypto'
import MailComposer from 'nodemailer/lib/mail-composer'

/**
 * Nodemailer's default DKIM list lacks List-Unsubscribe-Post, which RFC 8058 requires to be
 * covered by the signature.
 */
export const SIGNED_HEADERS = [
    'From', 'Sender', 'Reply-To', 'Subject', 'Date', 'Message-ID', 'To', 'Cc', 'MIME-Version',
    'Content-Type', 'Content-Transfer-Encoding', 'List-Unsubscribe', 'List-Unsubscribe-Post', 'Auto-Submitted',
].join(':')

export function contentHash(input: { recipient: string; subject: string; html: string; text: string | null; unsubscribeUrl: string }): string {
    return createHash('sha256')
        .update(JSON.stringify([input.recipient, input.subject, input.html, input.text, input.unsubscribeUrl]))
        .digest('hex')
}

export function newMessageId(fromEmail: string): string {
    return `<${randomUUID()}@${fromEmail.split('@')[1]}>`
}

export function buildMime(input: {
    fromName?: string
    fromEmail: string
    to: string
    subject: string
    html: string
    text: string | null
    unsubscribeUrl: string
    messageId: string
    date: Date
}): Promise<Buffer> {
    const composer = new MailComposer({
        from: input.fromName ? { name: input.fromName, address: input.fromEmail } : input.fromEmail,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text ?? undefined,
        messageId: input.messageId,
        date: input.date,
        headers: {
            // prepared: nodemailer must not encode or re-fold the URL.
            'List-Unsubscribe': { prepared: true, value: `<${input.unsubscribeUrl}>` },
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            'Auto-Submitted': 'auto-generated',
        },
        disableFileAccess: true,
        disableUrlAccess: true,
    })
    return composer.compile().build()
}

/** Server text, safe to store: no addresses, no control characters, bounded. */
export function redactResponse(response: string | undefined | null): string | null {
    if (!response) return null
    return response
        .slice(0, 2000)
        .replace(/[^\s<>()[\]:;,"']+@[^\s<>()[\]:;,"']+/g, '[address]')
        .replace(/\p{Cc}+/gu, ' ')
        .trim()
        .slice(0, 500)
}

export type FailureClass =
    | { kind: 'permanent'; code: 'no_such_user' | 'policy_refused'; suppressed: boolean }
    | { kind: 'transient'; code: string }
    | { kind: 'uncertain' }

export interface SendFailure {
    code?: string
    responseCode?: number
    response?: string
    command?: string
    bodyStarted?: boolean
}

export function classifyFailure(error: SendFailure): FailureClass {
    const status = error.responseCode ?? 0
    // Our own relay login being refused says nothing about the message.
    if (error.code === 'EAUTH') return { kind: 'transient', code: 'auth_failed' }
    if (status >= 500 && status < 600) {
        // 5.1.1 about the recipient only: at MAIL FROM it would be about our own address.
        const noSuchUser = status === 550 && /\b5\.1\.1\b/.test(error.response ?? '')
            && (error.command === 'RCPT TO' || error.command === 'DATA')
        return noSuchUser
            ? { kind: 'permanent', code: 'no_such_user', suppressed: true }
            : { kind: 'permanent', code: 'policy_refused', suppressed: false }
    }
    if (status >= 400 && status < 500) return { kind: 'transient', code: `smtp_${status}` }
    // No refusal from the server. Unless it is proven that the body never left, assume it did.
    return error.bodyStarted === false ? { kind: 'transient', code: 'connection_failed' } : { kind: 'uncertain' }
}

const RETRY_MINUTES = [5, 15, 60, 180, 360]

export function retryDelayMs(attempts: number): number {
    return RETRY_MINUTES[Math.min(Math.max(attempts, 1), RETRY_MINUTES.length) - 1] * 60_000
}

/** Pause after 5 permanent refusals in a row, or above 5% of the last 100 with 20 finished. */
export function breakerTrips(newestFirst: boolean[]): boolean {
    const last = newestFirst.slice(0, 100)
    if (last.length >= 5 && last.slice(0, 5).every(Boolean)) return true
    return last.length >= 20 && last.filter(Boolean).length / last.length > 0.05
}
