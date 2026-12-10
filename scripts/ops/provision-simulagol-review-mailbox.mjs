#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createPublicKey } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { readSshHost } from './xmail-database-rehearsal.mjs'

const address = 'play-review@simulagol.com'
const domainName = 'simulagol.com'
const organizationSlug = 'simula-gol'
const selector = 'skaleclub'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const failureCodes = ['RUNTIME', 'PLATFORM_ADMIN', 'ORG_CONFLICT', 'DOMAIN_CONFLICT', 'ADDRESS_CONFLICT',
    'MAILBOX_CONFLICT', 'FOLDER_CONFLICT', 'IDENTITY_CONFLICT', 'SCHEMA', 'TIMEOUT', 'DATABASE']

export function parseArgs(args) {
    if (!args.length || (args.length === 1 && args[0] === '--plan')) return { mode: 'plan' }
    if (args.length === 3 && ['--inspect', '--apply'].includes(args[0]) && args[1] === '--ssh-env-file'
        && args[2] && !args[2].startsWith('-')) return { mode: args[0].slice(2), file: args[2] }
    throw new Error('Usage: node scripts/ops/provision-simulagol-review-mailbox.mjs [--plan | (--inspect | --apply) --ssh-env-file <path>]')
}

// Serialized as a self-contained program for the running Node container.
async function inContainer(mode, { address, domainName, organizationSlug, selector }) {
    const crypto = require('node:crypto')
    const postgres = require('postgres')
    const apply = mode === 'apply'
    const fail = (code) => { throw new Failure(code) }
    class Failure extends Error {}

    const deadline = setTimeout(() => {
        process.stderr.write(JSON.stringify({ code: 'TIMEOUT' }))
        process.exit(124)
    }, 30_000)
    deadline.unref()

    let sql
    try {
        const { DATABASE_URL, OUTLOOK_TOKEN_ENCRYPTION_KEY } = process.env
        if (process.env.NODE_ENV !== 'production' || !DATABASE_URL || !OUTLOOK_TOKEN_ENCRYPTION_KEY) fail('RUNTIME')
        const host = process.env.MAIL_HOST || 'localhost'
        const smtpPort = parseInt(process.env.SMTP_SUBMISSION_PORT || '2587', 10)
        const imapPort = parseInt(process.env.IMAP_PORT || '2993', 10)
        if ([smtpPort, imapPort].some(port => !Number.isInteger(port) || port < 1 || port > 65535)) fail('RUNTIME')

        // Match src/server/lib/crypto.ts and native-mail.ts in the production runtime.
        const key = crypto.createHash('sha256').update(OUTLOOK_TOKEN_ENCRYPTION_KEY).digest()
        function nativePlaceholder() {
            const iv = crypto.randomBytes(12)
            const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
            const ciphertext = Buffer.concat([cipher.update('__NATIVE__', 'utf8'), cipher.final()])
            return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.')
        }
        function isNativePlaceholder(value) {
            try {
                const parts = value.split('.')
                if (parts.length !== 3 || !parts.every(part => /^[\w-]+$/.test(part))) return false
                const [iv, tag, ciphertext] = parts.map(part => Buffer.from(part, 'base64url'))
                if (iv.length !== 12 || tag.length !== 16) return false
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
                decipher.setAuthTag(tag)
                return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8') === '__NATIVE__'
            } catch {
                return false
            }
        }

        const folders = [['INBOX', 'Inbox', 'inbox'], ['Sent', 'Sent', 'sent'], ['Drafts', 'Drafts', 'drafts'],
            ['Archive', 'Archive', 'archive'], ['Trash', 'Trash', 'trash'], ['Spam', 'Spam', 'spam']]
        const reviewSource = 'operator-provisioned:simulagol-play-review'
        sql = postgres(DATABASE_URL, { max: 1, prepare: false, connect_timeout: 8, debug: false, onnotice: () => {} })
        const result = await sql.begin(apply ? 'read write' : 'isolation level repeatable read read only', async tx => {
            await tx`SET LOCAL lock_timeout = '2s'`
            await tx`SET LOCAL statement_timeout = '5s'`
            await tx`SET LOCAL idle_in_transaction_session_timeout = '8s'`
            // Fail if a filtered relation would make a collision invisible.
            await tx`SET LOCAL row_security = off`
            if (apply) {
                await tx`SELECT pg_advisory_xact_lock(hashtextextended(${address}, 7))`
                await tx`SELECT pg_advisory_xact_lock(hashtext(${'xmail:provisioning:domain:' + domainName}))`
                // Domain names have no uniqueness constraint. Serialize catalog writers briefly.
                await tx`LOCK TABLE public.domains IN SHARE ROW EXCLUSIVE MODE`
            }

            const [schema] = await tx`SELECT
                to_regclass('public.xmail_identity_user_controls') IS NOT NULL AS controls,
                to_regclass('public.xmail_identity_bindings') IS NOT NULL AS bindings,
                to_regclass('public.mailbox_delegates') IS NOT NULL AS delegates,
                to_regclass('public.microsite_mail_domains') IS NOT NULL AS microsites`
            if (schema.controls !== schema.bindings) fail('SCHEMA')
            const admins = await tx`SELECT id FROM public.users WHERE is_admin LIMIT 2`
            if (admins.length !== 1) fail('PLATFORM_ADMIN')

            const orgs = await tx`SELECT id, slug, name, owner_id, outreach_enabled FROM public.organizations
                WHERE lower(slug) = ${organizationSlug} OR lower(name) = 'simulagol' LIMIT 2`
            let [org] = orgs
            if (orgs.length > 1 || (org && (org.slug !== organizationSlug || org.name !== 'SimulaGol'
                || org.owner_id !== admins[0].id || org.outreach_enabled !== false))) fail('ORG_CONFLICT')

            const domains = await tx`SELECT id, name, organization_id, verification_token, verification_method,
                verification_status, verified_at, dkim_selector, dkim_public_key, dkim_private_key IS NOT NULL AS has_dkim_key
                FROM public.domains WHERE lower(name) = ${domainName} OR organization_id = ${org?.id ?? null} LIMIT 2`
            let [domain] = domains
            if (domains.length > 1 || (domain && (!org || domain.organization_id !== org.id || domain.name !== domainName
                || domain.verification_method !== 'dns' || domain.dkim_selector !== selector || !domain.has_dkim_key
                || !['pending', 'failed', 'verified'].includes(domain.verification_status)
                || (domain.verification_status === 'verified') !== (domain.verified_at !== null)))) fail('DOMAIN_CONFLICT')
            if (domain) {
                try {
                    const publicKey = crypto.createPublicKey(domain.dkim_public_key)
                    if (publicKey.asymmetricKeyType !== 'rsa' || publicKey.asymmetricKeyDetails.modulusLength !== 2048
                        || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(domain.verification_token)) fail('DOMAIN_CONFLICT')
                    domain.dkim_public_key = publicKey.export({ type: 'spki', format: 'pem' })
                } catch {
                    fail('DOMAIN_CONFLICT')
                }
            }
            if (schema.microsites && (await tx`SELECT 1 FROM public.microsite_mail_domains
                WHERE domain = ${domainName} OR organization_id = ${org?.id ?? null} LIMIT 1`).length) fail('DOMAIN_CONFLICT')

            const users = await tx`SELECT id, email, is_admin, email_verified, password_hash IS NOT NULL AS has_password,
                (two_factor_enabled OR two_factor_secret IS NOT NULL) AS has_two_factor, last_login_at IS NOT NULL AS has_login
                FROM public.users WHERE lower(email) = ${address} LIMIT 2`
            let [user] = users
            if (users.length > 1 || (user && (!org || !domain || user.email !== address || user.is_admin
                || !user.email_verified || user.has_password || user.has_two_factor || user.has_login))) fail('ADDRESS_CONFLICT')

            const [conflicts] = await tx`SELECT
                EXISTS(SELECT 1 FROM public.credentials WHERE organization_id = ${org?.id ?? null}) AS has_credentials,
                EXISTS(SELECT 1 FROM public.campaigns WHERE organization_id = ${org?.id ?? null}) AS has_campaigns,
                EXISTS(SELECT 1 FROM public.email_accounts WHERE lower(email) = ${address} OR organization_id = ${org?.id ?? null}) AS has_outreach,
                EXISTS(SELECT 1 FROM public.outlook_mailboxes WHERE lower(email) = ${address} OR organization_id = ${org?.id ?? null}) AS has_outlook,
                EXISTS(SELECT 1 FROM public.routes WHERE lower(address) = ${address} OR organization_id = ${org?.id ?? null}) AS has_routes`
            if (Object.values(conflicts).some(Boolean)) fail('ADDRESS_CONFLICT')

            const members = await tx`SELECT user_id, organization_id, role FROM public.organization_users
                WHERE organization_id = ${org?.id ?? null} OR user_id = ${user?.id ?? null} LIMIT 2`
            if (user ? (members.length !== 1 || members[0].user_id !== user.id
                || members[0].organization_id !== org.id || members[0].role !== 'viewer') : members.length !== 0) fail('ORG_CONFLICT')

            if (user && schema.controls) {
                const [control] = await tx`SELECT review_source, disabled_at FROM public.xmail_identity_user_controls WHERE user_id = ${user.id}`
                const bindings = await tx`SELECT 1 FROM public.xmail_identity_bindings WHERE user_id = ${user.id} LIMIT 1`
                if (bindings.length || !control || control.review_source !== reviewSource || control.disabled_at !== null) fail('IDENTITY_CONFLICT')
            }

            const boxes = await tx`SELECT id, user_id, email, is_active, is_native, is_default,
                smtp_host, smtp_port, smtp_username, smtp_password_encrypted, smtp_secure,
                imap_host, imap_port, imap_username, imap_password_encrypted, imap_secure, skip_tls_verify
                FROM public.mailboxes WHERE lower(email) = ${address} OR user_id = ${user?.id ?? null} LIMIT 2`
            let [mailbox] = boxes
            if (user ? (boxes.length !== 1 || mailbox.user_id !== user.id || mailbox.email !== address
                || !mailbox.is_active || !mailbox.is_native || !mailbox.is_default || mailbox.skip_tls_verify
                || mailbox.smtp_host !== host || mailbox.imap_host !== host || mailbox.smtp_port !== smtpPort || mailbox.imap_port !== imapPort
                || mailbox.smtp_username !== address || mailbox.imap_username !== address || mailbox.smtp_secure || mailbox.imap_secure
                || !isNativePlaceholder(mailbox.smtp_password_encrypted) || !isNativePlaceholder(mailbox.imap_password_encrypted)) : boxes.length !== 0) fail('MAILBOX_CONFLICT')
            if (mailbox && schema.delegates && (await tx`SELECT 1 FROM public.mailbox_delegates
                WHERE mailbox_id = ${mailbox.id} OR user_id = ${user.id} LIMIT 1`).length) fail('MAILBOX_CONFLICT')

            const created = { organization: false, domain: false, user: false, mailbox: false, localControl: false }
            if (apply && !org) {
                [org] = await tx`INSERT INTO public.organizations (slug, name, owner_id, outreach_enabled)
                    VALUES (${organizationSlug}, 'SimulaGol', ${admins[0].id}, false) RETURNING id`
                created.organization = true
            }
            if (apply && !domain) {
                const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
                    modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
                    publicKeyEncoding: { type: 'spki', format: 'pem' },
                })
                const inserted = await tx`INSERT INTO public.domains (organization_id, name, verification_method,
                    verification_status, verification_token, dkim_selector, dkim_private_key, dkim_public_key)
                    VALUES (${org.id}, ${domainName}, 'dns', 'pending', ${crypto.randomUUID()}, ${selector}, ${privateKey}, ${publicKey})
                    RETURNING id, verification_status, verification_token, dkim_public_key`
                domain = inserted[0]
                created.domain = true
            }
            if (apply && !user) {
                [user] = await tx`INSERT INTO public.users (email, first_name, last_name, password_hash, is_admin, email_verified)
                    VALUES (${address}, 'Play Review', 'SimulaGol', NULL, false, true) RETURNING id`
                created.user = true
                await tx`INSERT INTO public.organization_users (organization_id, user_id, role)
                    VALUES (${org.id}, ${user.id}, 'viewer')`
                if (schema.controls) {
                    await tx`INSERT INTO public.xmail_identity_user_controls (user_id, review_source, sessions_valid_after)
                        VALUES (${user.id}, ${reviewSource}, clock_timestamp())`
                    created.localControl = true
                }
                const placeholder = nativePlaceholder()
                const inserted = await tx`INSERT INTO public.mailboxes (user_id, email, smtp_host, smtp_port, smtp_username,
                    smtp_password_encrypted, smtp_secure, imap_host, imap_port, imap_username, imap_password_encrypted,
                    imap_secure, is_default, is_native, is_active)
                    VALUES (${user.id}, ${address}, ${host}, ${smtpPort}, ${address}, ${placeholder}, false,
                        ${host}, ${imapPort}, ${address}, ${placeholder}, false, true, true, true) RETURNING id`
                mailbox = inserted[0]
                created.mailbox = true
                const uidValidity = Math.floor(Date.now() / 1000)
                await tx`INSERT INTO public.mail_folders ${tx(folders.map(([remoteId, name, type]) => ({
                    mailbox_id: mailbox.id, remote_id: remoteId, name, type, uid_validity: uidValidity,
                })))}`
            }

            let folderCount = 0
            if (mailbox) {
                const actual = await tx`SELECT remote_id, name, type, uid_validity FROM public.mail_folders WHERE mailbox_id = ${mailbox.id} LIMIT 7`
                if (actual.length !== folders.length || !folders.every(([remoteId, name, type]) => actual.some(row =>
                    row.remote_id === remoteId && row.name === name && row.type === type && row.uid_validity > 0))) fail('FOLDER_CONFLICT')
                folderCount = actual.length
            }
            return {
                organizationId: org?.id ?? null, domainId: domain?.id ?? null, userId: user?.id ?? null, mailboxId: mailbox?.id ?? null,
                domainStatus: domain?.verification_status ?? null, verificationToken: domain?.verification_token ?? null,
                dkimPublicKey: domain?.dkim_public_key ?? null, localControl: Boolean(user && schema.controls), folderCount, created,
            }
        })
        await sql.end({ timeout: 2 })
        sql = undefined
        process.stdout.write(JSON.stringify(result))
    } catch (error) {
        process.stderr.write(JSON.stringify({ code: error instanceof Failure ? error.message : 'DATABASE' }))
        process.exitCode = 1
    } finally {
        try { if (sql) await sql.end({ timeout: 2 }) } catch { /* Untrusted driver errors stay private. */ }
        clearTimeout(deadline)
    }
}

export function remoteProgram(mode) {
    if (!['apply', 'inspect'].includes(mode)) throw new Error('Invalid remote operation.')
    return `(${inContainer.toString()})(${JSON.stringify(mode)}, ${JSON.stringify({ address, domainName, organizationSlug, selector })})\n`
}

export function publicResult(mode, raw) {
    const { organizationId, domainId, userId, mailboxId, domainStatus, verificationToken, dkimPublicKey, localControl, folderCount, created } = raw
    const ids = [organizationId, domainId, userId, mailboxId]
    const createdKeys = ['organization', 'domain', 'user', 'mailbox', 'localControl']
    if (ids.some(id => id !== null && (typeof id !== 'string' || !uuidPattern.test(id)))
        || (mode === 'apply' && ids.includes(null)) || (domainId && !organizationId) || (userId && !domainId)
        || (userId === null) !== (mailboxId === null) || ![null, 'pending', 'failed', 'verified'].includes(domainStatus)
        || (domainId === null) !== (domainStatus === null) || folderCount !== (mailboxId ? 6 : 0)
        || typeof localControl !== 'boolean' || (localControl && !userId)
        || !created || createdKeys.some(key => typeof created[key] !== 'boolean' || (mode === 'inspect' && created[key]))) {
        throw new Error('Unexpected remote receipt.')
    }
    let dnsRecords = null
    if (domainId) {
        if (typeof verificationToken !== 'string' || !uuidPattern.test(verificationToken) || typeof dkimPublicKey !== 'string'
            || !/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?$/.test(dkimPublicKey)) {
            throw new Error('Invalid public DNS material in remote receipt.')
        }
        const key = createPublicKey(dkimPublicKey)
        if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength !== 2048) throw new Error('Invalid public DKIM key.')
        const publicKey = key.export({ type: 'spki', format: 'der' }).toString('base64')
        dnsRecords = [
            { type: 'MX', name: '@', priority: 10, value: 'mx.skale.club' },
            { type: 'TXT', name: '@', value: `skaleclub-verification:${verificationToken}` },
            { type: 'TXT', name: '@', value: 'v=spf1 mx ~all' },
            { type: 'TXT', name: `${selector}._domainkey.${domainName}`, value: `v=DKIM1; k=rsa; p=${publicKey}` },
        ]
    }
    return {
        mode, address, organizationSlug, organizationId, domainId, userId, mailboxId, domainStatus,
        hasPassword: userId ? false : null, localControl, folderCount,
        created: Object.fromEntries(createdKeys.map(key => [key, created[key]])), dnsRecords,
    }
}

function run(mode, file) {
    const host = readSshHost(file)
    const result = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8',
        `root@${host}`, 'docker', 'exec', '-i', 'xmail', 'node'], {
        input: remoteProgram(mode), encoding: 'utf8', timeout: 42_000, maxBuffer: 16_384, windowsHide: true,
    })
    if (result.status !== 0 || result.error) {
        let code = result.error?.code === 'ETIMEDOUT' ? 'TIMEOUT' : 'SSH'
        try {
            const report = JSON.parse(result.stderr)
            if (failureCodes.includes(report.code)) code = report.code
        } catch { /* Never relay driver, shell, or raw SSH output. */ }
        throw new Error(`Mailbox ${mode} failed (${code}). Inspect before retrying an interrupted apply.`)
    }
    try {
        return publicResult(mode, JSON.parse(result.stdout))
    } catch {
        throw new Error('The remote receipt could not be validated. Inspect before retrying an apply.')
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const { mode, file } = parseArgs(process.argv.slice(2))
        const result = mode === 'plan' ? {
            mode, address, organizationSlug, connectsToServer: false,
            intent: 'Inspect or create the dedicated organization, pending domain and passwordless native mailbox with six folders.',
            access: 'Existing platform admin via webmail. Public inbound mail requires DNS publication and domain verification.',
        } : run(mode, file)
        console.log(JSON.stringify(result, null, 2))
    } catch (error) {
        console.error(error.code ? 'Cannot read the declared SSH host file.' : error.message)
        process.exitCode = 1
    }
}
