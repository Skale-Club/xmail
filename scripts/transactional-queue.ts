/**
 * State of the transactional e-mail queue and the way to resume it after the breaker opened.
 *
 * Usage (DATABASE_URL and XMAIL_TRANSACTIONAL_ORG_ID set):
 *   npx tsx scripts/transactional-queue.ts --status
 *   npx tsx scripts/transactional-queue.ts --resume
 */
import 'dotenv/config'
import postgres from 'postgres'
import { createTransactionalStore } from '../src/server/lib/transactional/store'

async function main(): Promise<void> {
    const url = process.env.DIRECT_URL || process.env.DATABASE_URL
    const organizationId = process.env.XMAIL_TRANSACTIONAL_ORG_ID?.trim()
    const resume = process.argv.includes('--resume')
    if (!url || !organizationId || (!resume && !process.argv.includes('--status'))) {
        console.error('Set DATABASE_URL and XMAIL_TRANSACTIONAL_ORG_ID, then pass --status or --resume.')
        process.exit(1)
    }
    // TLS as the URL says; Supabase needs it even when the URL says nothing.
    const sql = postgres(url, {
        prepare: false,
        onnotice: () => { },
        ...(/supabase\.(co|com)/.test(url) ? { ssl: 'require' as const } : {}),
    })
    try {
        const store = createTransactionalStore(sql)
        if (resume) {
            await store.resume(organizationId, new Date())
            console.log('Resumed.')
        }
        const state = await store.queueState(organizationId)
        console.log(state.pausedAt ? `Paused since ${state.pausedAt.toISOString()} (${state.pauseReason})` : 'Running')
        if (state.resumedAt) console.log(`Last resumed ${state.resumedAt.toISOString()}`)
        console.log('Messages by status:', await store.counts(organizationId))
    } finally {
        await sql.end({ timeout: 5 })
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
