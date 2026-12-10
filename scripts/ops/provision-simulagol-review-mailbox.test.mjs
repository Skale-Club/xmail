import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { parseArgs, publicResult, remoteProgram } from './provision-simulagol-review-mailbox.mjs'

const adminId = '00000000-0000-4000-8000-000000000001'
const organizationId = '00000000-0000-4000-8000-000000000002'
const domainId = '00000000-0000-4000-8000-000000000003'
const userId = '00000000-0000-4000-8000-000000000004'
const mailboxId = '00000000-0000-4000-8000-000000000005'

async function simulate(mode, { conflict = false, failFolders = false } = {}) {
    const fixtureKey = 'offline-only-fixture'
    const statements = []
    const mockProcess = {
        env: { NODE_ENV: 'production', DATABASE_URL: 'fixture', OUTLOOK_TOKEN_ENCRYPTION_KEY: fixtureKey },
        stdout: { write: data => { report.stdout = data } },
        stderr: { write: data => { report.stderr = data } },
    }
    const report = { statements, committed: false, transaction: null, stdout: null, stderr: null }
    let folders
    function tx(strings, ...values) {
        if (strings.length && !strings.raw) return strings
        const query = strings.join('?').trim().replace(/\s+/g, ' ')
        statements.push(query)
        if (/^SET LOCAL|^SELECT pg_advisory|^LOCK TABLE/.test(query)) return []
        if (query.startsWith('SELECT to_regclass')) return [{ controls: true, bindings: true, delegates: true, microsites: true }]
        if (query.startsWith('SELECT id FROM public.users WHERE is_admin')) return [{ id: adminId }]
        if (query.includes('FROM public.organizations')) return []
        if (query.includes('FROM public.domains')) return []
        if (query.includes('FROM public.microsite_mail_domains')) return []
        if (query.includes('FROM public.users WHERE lower(email)')) return conflict ? [{ id: userId, has_password: true }] : []
        if (query.startsWith('SELECT EXISTS(')) return [{ has_credentials: false, has_campaigns: false, has_outreach: false, has_outlook: false, has_routes: false }]
        if (query.includes('FROM public.organization_users') || query.includes('FROM public.mailboxes')) return []
        if (query.startsWith('INSERT INTO public.organizations')) return [{ id: organizationId }]
        if (query.startsWith('INSERT INTO public.domains')) {
            assert.equal(crypto.createPrivateKey(values[4]).asymmetricKeyDetails.modulusLength, 2048)
            return [{ id: domainId, verification_status: 'pending', verification_token: values[2], dkim_public_key: values[5] }]
        }
        if (query.startsWith('INSERT INTO public.users')) return [{ id: userId }]
        if (/^INSERT INTO public\.(organization_users|xmail_identity_user_controls)/.test(query)) return []
        if (query.startsWith('INSERT INTO public.mailboxes')) {
            const [iv, tag, ciphertext] = values[5].split('.').map(value => Buffer.from(value, 'base64url'))
            const decipher = crypto.createDecipheriv('aes-256-gcm', crypto.createHash('sha256').update(fixtureKey).digest(), iv)
            decipher.setAuthTag(tag)
            assert.equal(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(), '__NATIVE__')
            assert.equal(values[5], values[9])
            return [{ id: mailboxId }]
        }
        if (query.startsWith('INSERT INTO public.mail_folders')) {
            folders = values[0]
            return []
        }
        if (query.includes('FROM public.mail_folders')) return failFolders ? [] : folders
        throw new Error('Unexpected fixture query')
    }
    const postgres = () => ({
        async begin(options, body) {
            report.transaction = options
            try {
                const result = await body(tx)
                report.committed = !options.endsWith('read only')
                return result
            } catch (error) {
                report.error = error.message
                throw error
            }
        },
        async end() {},
    })
    await runInNewContext(remoteProgram(mode), {
        require: name => name === 'postgres' ? postgres : crypto, process: mockProcess, Buffer, setTimeout, clearTimeout,
    })
    return report
}

test('parses an offline plan by default and requires an explicit host file for remote modes', () => {
    assert.deepEqual(parseArgs([]), { mode: 'plan' })
    assert.deepEqual(parseArgs(['--inspect', '--ssh-env-file', 'fixture.txt']), { mode: 'inspect', file: 'fixture.txt' })
    for (const args of [['--apply'], ['--apply', '--ssh-env-file', ''], ['--plan', '--ssh-env-file', 'fixture.txt']]) {
        assert.throws(() => parseArgs(args), /Usage:/)
    }
})

test('inspects in a read-only transaction without issuing database writes', async () => {
    const report = await simulate('inspect')
    assert.equal(report.transaction, 'isolation level repeatable read read only')
    assert.ok(!report.statements.some(query => /^(INSERT|UPDATE|DELETE|LOCK)/.test(query)))
    const receipt = publicResult('inspect', JSON.parse(report.stdout))
    assert.equal(receipt.mailboxId, null)
})

test('applies the passwordless mailbox with public-only DNS details', async () => {
    const report = await simulate('apply')
    assert.equal(report.stderr, null, `${report.error}: ${report.statements.at(-1)}`)
    assert.equal(report.committed, true)
    const raw = JSON.parse(report.stdout)
    const receipt = publicResult('apply', { ...raw, unexpected: 'untrusted remote value' })
    assert.equal(receipt.domainStatus, 'pending')
    assert.equal(receipt.folderCount, 6)
    assert.equal(receipt.hasPassword, false)
    assert.equal(receipt.dnsRecords[0].value, 'mx.skale.club')
    assert.ok(receipt.created.localControl)
    assert.ok(!/PRIVATE|untrusted|__NATIVE__/.test(JSON.stringify(receipt)))
    assert.ok(!report.statements.some(query => /INSERT INTO public\.(credentials|email_accounts|mailbox_delegates|xmail_identity_bindings)/.test(query)))
})

test('refuses conflicting addresses and rejects incomplete writes before commit', async () => {
    const conflict = await simulate('apply', { conflict: true })
    assert.deepEqual(JSON.parse(conflict.stderr), { code: 'ADDRESS_CONFLICT' })
    assert.ok(!conflict.statements.some(query => query.startsWith('INSERT')))
    const incomplete = await simulate('apply', { failFolders: true })
    assert.deepEqual(JSON.parse(incomplete.stderr), { code: 'FOLDER_CONFLICT' })
    assert.equal(incomplete.committed, false)
})
