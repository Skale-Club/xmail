import { generateKeyPairSync } from 'node:crypto'
import { dkimVerify } from 'mailauth'
import { describe, expect, it } from 'vitest'
import { parseRawEmail } from '../../mail'
import { signAndSelfVerify } from '../../dkim-self-verify'
import { isOriginalPart, originalMessageId, parsePermanentFailure } from '../bounce'
import { describeTransactionalState, resolveTransactionalConfig } from '../config'
import {
    SIGNED_HEADERS, breakerTrips, buildMime, classifyFailure, contentHash, redactResponse, retryDelayMs,
} from '../message'

const ENV = {
    XMAIL_TRANSACTIONAL_API_KEY: 'k'.repeat(32),
    XMAIL_TRANSACTIONAL_ORG_ID: '2102cc00-0000-4000-8000-0000000000b1',
    XMAIL_TRANSACTIONAL_FROM_EMAIL: 'avisos@sender.test',
}

describe('settings', () => {
    it('is closed and quiet when nothing is set, empty strings included', () => {
        expect(describeTransactionalState({})).toMatchObject({ enabled: false, partial: false })
        expect(describeTransactionalState({ XMAIL_TRANSACTIONAL_API_KEY: '' }).partial).toBe(false)
        expect(resolveTransactionalConfig({})).toBeNull()
    })

    it.each(Object.keys(ENV))('is closed and partial without %s', (name) => {
        const env = { ...ENV, [name]: '' }
        expect(describeTransactionalState(env)).toEqual({ enabled: false, partial: true, missing: [name] })
        expect(resolveTransactionalConfig(env)).toBeNull()
    })

    it('is closed by a short key or an invalid daily limit', () => {
        expect(resolveTransactionalConfig({ ...ENV, XMAIL_TRANSACTIONAL_API_KEY: 'k'.repeat(31) })).toBeNull()
        for (const bad of ['0', '-1', '2.5', 'many']) {
            expect(resolveTransactionalConfig({ ...ENV, XMAIL_TRANSACTIONAL_DAILY_LIMIT: bad })).toBeNull()
        }
    })

    it('defaults the daily limit to 30', () => {
        expect(resolveTransactionalConfig(ENV)?.dailyLimit).toBe(30)
        expect(resolveTransactionalConfig({ ...ENV, XMAIL_TRANSACTIONAL_DAILY_LIMIT: '5' })?.dailyLimit).toBe(5)
    })
})

describe('outcomes', () => {
    it('treats a missing answer as uncertain unless the body provably never left', () => {
        expect(classifyFailure({ code: 'ETIMEDOUT', command: 'CONN' })).toEqual({ kind: 'uncertain' })
        expect(classifyFailure({ code: 'ETIMEDOUT', bodyStarted: true })).toEqual({ kind: 'uncertain' })
        expect(classifyFailure({ code: 'ETIMEDOUT', bodyStarted: false }).kind).toBe('transient')
    })

    it('suppresses only 550 5.1.1 about the recipient', () => {
        const response = '550 5.1.1 unknown'
        expect(classifyFailure({ responseCode: 550, response, command: 'RCPT TO' })).toMatchObject({ suppressed: true })
        expect(classifyFailure({ responseCode: 550, response, command: 'MAIL FROM' })).toMatchObject({ suppressed: false })
        expect(classifyFailure({ responseCode: 553, response, command: 'RCPT TO' })).toMatchObject({ suppressed: false })
    })

    it('grows the retry gaps', () => {
        expect([1, 2, 3, 4, 5, 6].map((n) => retryDelayMs(n) / 60_000)).toEqual([5, 15, 60, 180, 360, 360])
    })

    it('opens the breaker on 5 refusals in a row or above 5% with 20 finished', () => {
        expect(breakerTrips(Array(4).fill(true))).toBe(false)
        expect(breakerTrips(Array(5).fill(true))).toBe(true)
        const mixed = (refused: number, total: number) =>
            [...Array(total - refused).fill(false), ...Array(refused).fill(true)]
        expect(breakerTrips(mixed(1, 20))).toBe(false)
        expect(breakerTrips(mixed(2, 20))).toBe(true)
        expect(breakerTrips(mixed(2, 19))).toBe(false)
        expect(breakerTrips(mixed(5, 100))).toBe(false)
        expect(breakerTrips(mixed(6, 100))).toBe(true)
    })

    it('redacts addresses and bounds stored server text', () => {
        expect(redactResponse('550 5.1.1 <a.b+c@dest.test> no\r\nsuch user x@y.io')).toBe('550 5.1.1 <[address]> no such user [address]')
        expect(redactResponse('x'.repeat(5000))).toHaveLength(500)
        expect(redactResponse('')).toBeNull()
    })

    it('hashes content, not expiry', () => {
        const base = { recipient: 'a@b.test', subject: 's', html: '<p>', text: null, unsubscribeUrl: 'https://x.test/u' }
        expect(contentHash(base)).toBe(contentHash({ ...base }))
        expect(contentHash(base)).not.toBe(contentHash({ ...base, subject: 't' }))
    })
})

describe('MIME', () => {
    it('carries the required headers, signed, with no tracking', async () => {
        const raw = await buildMime({
            fromName: 'Avisos', fromEmail: 'avisos@sender.test', to: 'p@dest.test', subject: 'Olá',
            html: '<p>oi <a href="https://app.test/x">x</a></p>', text: 'oi', date: new Date(),
            unsubscribeUrl: `https://app.test/u?t=${'a'.repeat(120)}`, messageId: '<abc@sender.test>',
        })
        const { privateKey, publicKey } = generateKeyPairSync('rsa', {
            modulusLength: 2048,
            privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
            publicKeyEncoding: { type: 'spki', format: 'pem' },
        })
        const resolver = async () => [[`v=DKIM1; k=rsa; p=${publicKey.replace(/-----[A-Z ]+-----|\s/g, '')}`]]
        const signed = await signAndSelfVerify(raw, {
            domainName: 'sender.test', keySelector: 's1', privateKey, headerFieldNames: SIGNED_HEADERS,
        }, { resolver })
        expect(signed.verified).toBe(true)
        const [signature] = (await dkimVerify(signed.raw, { resolver })).results
        const covered = String((signature as { signingHeaders?: { keys?: unknown } }).signingHeaders?.keys).toLowerCase()
        expect(covered).toContain('list-unsubscribe-post')
        expect(covered).toContain('list-unsubscribe')

        const text = signed.raw.toString()
        expect(text).toContain(`List-Unsubscribe: <https://app.test/u?t=${'a'.repeat(120)}>`)
        expect(text).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click')
        expect(text).toContain('Auto-Submitted: auto-generated')
        expect(text).toContain('Message-ID: <abc@sender.test>')
        expect(text).toContain('multipart/alternative')
        expect(text).toMatch(/^Date: /m)
    })
})

describe('delivery reports', () => {
    const report = (statusType: string, originalType: string, action = 'failed', status = '5.1.1') => [
        'From: MAILER-DAEMON@dest.test', 'To: avisos@sender.test', 'Message-ID: <report@dest.test>',
        'Content-Type: multipart/report; report-type=delivery-status; boundary=b', 'MIME-Version: 1.0', '',
        '--b', 'Content-Type: text/plain', '', 'Could not deliver to other@dest.test', '',
        '--b', `Content-Type: ${statusType}`, '', 'Reporting-MTA: dns; dest.test', '',
        'Final-Recipient: rfc822; p@dest.test', `Action: ${action}`, `Status: ${status}`, '',
        '--b', `Content-Type: ${originalType}`, '', 'Subject: hi', 'Message-ID:', ' <orig@sender.test>', '',
        'Message-ID: <in-the-body@sender.test>', '--b--', '',
    ].join('\r\n')

    it.each(['message/rfc822', 'text/rfc822-headers'])(
        'reads what inbound storage keeps for a %s return',
        async (originalType) => {
            // The real parser used by the MX server.
            const parsed = await parseRawEmail(report('message/delivery-status', originalType))
            expect(parsePermanentFailure(parsed.plainBody!)).toMatchObject({ noSuchUser: true })
            const original = parsed.attachments.filter(isOriginalPart)
            expect(original).toHaveLength(1)
            expect(originalMessageId(original[0].content.toString())).toBe('<orig@sender.test>')
        },
    )

    it('ignores delays, temporary statuses and ordinary mail', () => {
        expect(parsePermanentFailure('Action: delayed\nStatus: 4.4.1')).toBeNull()
        expect(parsePermanentFailure('Action: failed\nStatus: 4.2.2')).toBeNull()
        expect(parsePermanentFailure('your message to a@b.test failed 550 5.1.1')).toBeNull()
        expect(parsePermanentFailure('Action: failed\nStatus: 5.7.1')).toMatchObject({ noSuchUser: false })
    })

    it('never takes a Message-ID from the returned body', () => {
        expect(originalMessageId('Subject: x\r\n\r\nMessage-ID: <body@x.test>')).toBeNull()
    })
})
