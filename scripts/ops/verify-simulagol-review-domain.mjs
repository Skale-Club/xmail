#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readSshHost } from './xmail-database-rehearsal.mjs'

const args = process.argv.slice(2)
if (!args.length || (args.length === 1 && args[0] === '--plan')) {
    console.log(JSON.stringify({ mode: 'plan', connectsToServer: false, domain: 'simulagol.com', intent: 'Inspect public DNS using the running Xmail verifier; apply only after all six checks and exact DKIM match.' }))
} else {
    try {
        if (args.length !== 3 || !['--inspect', '--apply'].includes(args[0]) || args[1] !== '--ssh-env-file') throw new Error('Usage: --inspect|--apply --ssh-env-file <path>')
        const apply = args[0] === '--apply'
        const program = `(${remote.toString()})(${JSON.stringify(apply)})`
        const result = spawnSync('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8', `root@${readSshHost(args[2])}`, 'docker', 'exec', '-i', 'xmail', 'node'], {
            input: program, encoding: 'utf8', timeout: 40000, windowsHide: true, maxBuffer: 16384,
        })
        if (result.status !== 0 || result.error) throw new Error('Domain verification failed; raw remote errors suppressed. Inspect before retrying.')
        const report = JSON.parse(result.stdout)
        if (report.domain !== 'simulagol.com' || typeof report.allChecksPass !== 'boolean' || report.mode !== (apply ? 'apply' : 'inspect')) throw new Error('Unexpected public receipt.')
        console.log(JSON.stringify(report, null, 2))
    } catch (error) {
        console.error(error.code ? 'Cannot read declared SSH host.' : error.message)
        process.exitCode = 1
    }
}

async function remote(apply) {
    const postgres = require('postgres')
    const crypto = require('node:crypto')
    const { resolver } = require('/app/dist/server/lib/dns-resolver.js')
    const { checkDomainDns, dkimPublicKeyToDnsValue } = require('/app/dist/server/lib/domain-dns.js')
    const deadline = setTimeout(() => process.exit(124), 32000)
    deadline.unref()
    let sql
    try {
        if (process.env.NODE_ENV !== 'production' || process.env.MAIL_HOST !== 'mx.skale.club' || !process.env.DATABASE_URL) throw new Error('Runtime')
        sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, connect_timeout: 8, debug: false, onnotice: () => {} })
        const rows = await sql`SELECT id, name, organization_id, verification_status, verification_token AS "verificationToken", dkim_selector AS "dkimSelector", dkim_public_key AS "dkimPublicKey" FROM public.domains WHERE name = 'simulagol.com'`
        if (rows.length !== 1 || rows[0].id !== '628f3ddd-3a6b-44a5-998b-86295eb92e79' || rows[0].organization_id !== '1c852582-dcff-463d-b24c-264aa1c1ee7f') throw new Error('Identity')
        const domain = rows[0]
        const outcome = await checkDomainDns(domain)
        const rawDkim = await resolver.resolveTxt('skaleclub._domainkey.simulagol.com').catch(() => [])
        const expectedKey = dkimPublicKeyToDnsValue(domain.dkimPublicKey)
        const exactDkim = rawDkim.some(parts => parts.join('').replace(/\s/g, '').split(';').includes('p=' + expectedKey))
        const allChecksPass = exactDkim && Object.values(outcome.dnsResults).every(item => item.found) && outcome.update.verifiedAt !== null
        let updated = false
        if (apply) {
            if (!allChecksPass) throw new Error('Public DNS not ready')
            const update = outcome.update
            await sql.begin(async tx => {
                await tx`SET LOCAL lock_timeout = '2s'`
                await tx`SET LOCAL statement_timeout = '5s'`
                const current = await tx`SELECT verification_token, dkim_public_key FROM public.domains WHERE id = ${domain.id} FOR UPDATE`
                if (current.length !== 1 || current[0].verification_token !== domain.verificationToken || current[0].dkim_public_key !== domain.dkimPublicKey) throw new Error('Changed domain')
                await tx`UPDATE public.domains SET verification_status = ${update.verificationStatus}, verified_at = ${update.verifiedAt},
                    spf_status = ${update.spfStatus}, spf_error = ${update.spfError}, dkim_status = ${update.dkimStatus}, dkim_error = ${update.dkimError},
                    dmarc_status = ${update.dmarcStatus}, dmarc_error = ${update.dmarcError}, mx_status = ${update.mxStatus}, mx_error = ${update.mxError},
                    return_path_status = ${update.returnPathStatus}, return_path_error = ${update.returnPathError}, updated_at = now()
                    WHERE id = ${domain.id}`
            })
            updated = true
        }
        const [state] = await sql`SELECT verification_status AS status, verified_at AS "verifiedAt", spf_status, dkim_status, dmarc_status, mx_status, return_path_status FROM public.domains WHERE id = ${domain.id}`
        console.log(JSON.stringify({ mode: apply ? 'apply' : 'inspect', domain: domain.name, allChecksPass, exactDkim, dnsResults: outcome.dnsResults, state, updated, publicDkimSha256: crypto.createHash('sha256').update(expectedKey).digest('hex') }))
    } catch {
        process.exitCode = 1
    } finally {
        if (sql) await sql.end({ timeout: 2 }).catch(() => {})
        clearTimeout(deadline)
    }
}
