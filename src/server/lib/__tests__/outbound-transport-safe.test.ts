/**
 * Safe MX mode of sendOutbound against a real socket server: the next MX is tried only after a
 * transient failure that is proven to have happened before the message body.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { startFakeSmtp, type FakeSmtp, type FakeSmtpMode } from '../../../test/fake-smtp'
import { sendOutbound, SafeSendError } from '../outbound-transport'
import { classifyFailure } from '../transactional/message'

const RAW = Buffer.from('From: a@sender.test\r\nTo: b@dest.test\r\nSubject: hi\r\n\r\nbody\r\n')
let server: FakeSmtp
afterEach(() => server?.close())

async function send(mode: FakeSmtpMode) {
    server = await startFakeSmtp(mode)
    return sendOutbound(
        { envelope: { from: 'a@sender.test', to: ['b@dest.test'] }, raw: RAW },
        ['b@dest.test'],
        undefined,
        {},
        {
            safeMx: true,
            port: server.port,
            // Two MX entries reaching the same server: the connection count shows the failover.
            resolveMx: async () => ['127.0.0.1', '127.0.0.1'],
            timeouts: { socket: 600, greeting: 600, connection: 600 },
        },
    )
}

const failureOf = (mode: FakeSmtpMode) => send(mode).then(
    () => { throw new Error('expected a failure') },
    (error: SafeSendError) => ({ error, outcome: classifyFailure(error) }),
)

describe('sendOutbound safe MX mode', () => {
    it('delivers one copy', async () => {
        await expect(send('ok')).resolves.toMatchObject({ response: expect.stringContaining('250') })
        expect(server.messages).toHaveLength(1)
        expect(server.connections).toBe(1)
    })

    it.each(['silent-after-dot', 'close-after-dot'] as const)('%s: exactly one copy, uncertain', async (mode) => {
        const { error, outcome } = await failureOf(mode)
        expect(error.bodyStarted).toBe(true)
        expect(outcome).toEqual({ kind: 'uncertain' })
        expect(server.messages).toHaveLength(1)
        expect(server.connections).toBe(1)
    })

    it('close-after-354: body started, so no second MX', async () => {
        const { outcome } = await failureOf('close-after-354')
        expect(outcome).toEqual({ kind: 'uncertain' })
        expect(server.connections).toBe(1)
    })

    it.each(['greet421', 'rcpt451', 'close-after-rcpt', 'silent-on-data'] as const)(
        '%s: proven before the body, next MX tried, transient',
        async (mode) => {
            const { error, outcome } = await failureOf(mode)
            expect(error.bodyStarted).toBe(false)
            expect(outcome.kind).toBe('transient')
            expect(server.connections).toBe(2)
            expect(server.messages).toHaveLength(0)
        },
    )

    it('4xx after the dot is a transient answer but is not repeated on the next MX', async () => {
        const { outcome } = await failureOf('dot451')
        expect(outcome).toEqual({ kind: 'transient', code: 'smtp_451' })
        expect(server.connections).toBe(1)
        expect(server.messages).toHaveLength(1)
    })

    it.each([
        ['rcpt550-nouser', 'no_such_user', true],
        ['rcpt550-policy', 'policy_refused', false],
        ['data554', 'policy_refused', false],
        ['dot554', 'policy_refused', false],
    ] as const)('%s: permanent, asked once', async (mode, code, suppressed) => {
        const { outcome } = await failureOf(mode)
        expect(outcome).toEqual({ kind: 'permanent', code, suppressed })
        expect(server.connections).toBe(1)
    })

    it('a failed MX lookup is transient and nothing is connected', async () => {
        const attempt = sendOutbound(
            { envelope: { from: 'a@sender.test', to: ['b@dest.test'] }, raw: RAW },
            ['b@dest.test'], undefined, {},
            { safeMx: true, resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'EDNS' }) } },
        )
        await expect(attempt).rejects.toMatchObject({ bodyStarted: false, code: 'EDNS' })
    })
})
