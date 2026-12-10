#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readSshHost } from './xmail-database-rehearsal.mjs'

const args = process.argv.slice(2)
if (!args.length || (args.length === 1 && args[0] === '--plan')) {
    console.log(JSON.stringify({ mode: 'plan', connectsToServer: false, recipient: 'play-review@simulagol.com', intent: 'Send one idempotent self-test through public MX with STARTTLS/DKIM, then confirm its stored folder. Normal greylisting remains enabled.' }))
} else {
    try {
        if (args.length !== 3 || args[0] !== '--send-self-test' || args[1] !== '--ssh-env-file') throw new Error('Usage: --send-self-test --ssh-env-file <path>')
        const result = spawnSync('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8', `root@${readSshHost(args[2])}`, 'docker', 'exec', '-i', 'xmail', 'node'], {
            input: `(${remote.toString()})()`, encoding: 'utf8', timeout: 45000, maxBuffer: 16384, windowsHide: true,
        })
        if (result.status !== 0 || result.error) throw new Error('Self-test failed; raw remote errors suppressed.')
        const report = JSON.parse(result.stdout)
        if (report.recipient !== 'play-review@simulagol.com' || !['delivered', 'greylisted'].includes(report.status)) throw new Error('Unexpected receipt.')
        console.log(JSON.stringify(report, null, 2))
    } catch (error) {
        console.error(error.code ? 'Cannot read declared SSH host.' : error.message)
        process.exitCode = 1
    }
}

async function remote() {
    const postgres = require('postgres')
    const nodemailer = require('nodemailer')
    const deadline = setTimeout(() => process.exit(124), 38000)
    deadline.unref()
    let sql
    try {
        if (process.env.NODE_ENV !== 'production' || process.env.MAIL_HOST !== 'mx.skale.club') throw new Error('Runtime')
        const recipient = 'play-review@simulagol.com'
        const messageId = '<simulagol-play-review-check-20261127@simulagol.com>'
        sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, connect_timeout: 8, debug: false, onnotice: () => {} })
        const delivered = () => sql`SELECT m.id, f.type AS folder, m.subject FROM public.mail_messages m JOIN public.mail_folders f ON f.id = m.folder_id
            WHERE m.mailbox_id = 'd2806003-d039-4598-8242-a930394b9c30' AND m.message_id = ${messageId}`
        const previous = await delivered()
        if (previous.length) {
            console.log(JSON.stringify({ recipient, messageId, status: 'delivered', alreadyPresent: true, stored: previous, externalProviderTested: false }))
            return
        }
        const [domain] = await sql`SELECT name, dkim_selector, dkim_private_key FROM public.domains WHERE id = '628f3ddd-3a6b-44a5-998b-86295eb92e79' AND name = 'simulagol.com' AND verification_status = 'verified' AND verified_at IS NOT NULL`
        if (!domain) throw new Error('Domain not ready')
        const transport = nodemailer.createTransport({ host: 'mx.skale.club', port: 25, secure: false, requireTLS: true,
            name: 'mx.skale.club', connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 20000,
            tls: { servername: 'mx.skale.club', rejectUnauthorized: true },
            dkim: { domainName: domain.name, keySelector: domain.dkim_selector, privateKey: domain.dkim_private_key }, logger: false, debug: false })
        try {
            const info = await transport.sendMail({ from: recipient, to: recipient, envelope: { from: recipient, to: [recipient] }, messageId,
                subject: 'SimulaGol reviewer mailbox verification', text: 'Operational self-test for the dedicated Google Play review mailbox. No credentials or reviewer invitation are included.' })
            const stored = await delivered()
            if (info.accepted.length !== 1 || stored.length !== 1) throw new Error('Delivery not observed')
            console.log(JSON.stringify({ recipient, messageId, status: 'delivered', alreadyPresent: false, stored, startTlsCertificateVerified: true, externalProviderTested: false }))
        } catch (error) {
            if (error.responseCode !== 451 || !/Greylisted/.test(error.response || '')) throw error
            console.log(JSON.stringify({ recipient, messageId, status: 'greylisted', responseCode: 451, observedAt: new Date().toISOString(), next: 'Retry after the normal five-minute greylist delay. No message was accepted; no protection was bypassed.' }))
        } finally { transport.close() }
    } catch { process.exitCode = 1 }
    finally { if (sql) await sql.end({ timeout: 2 }).catch(() => {}); clearTimeout(deadline) }
}
