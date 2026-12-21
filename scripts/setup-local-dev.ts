/**
 * Builds the local development database from zero and fills it with fictional mail:
 * `npm run db:dev:setup`. Safe to repeat: an existing schema only receives pending
 * migrations, and the seed skips what already exists.
 *
 * Runs only against the local stack (XMAIL_DEV_SUPABASE_PROJECT_REF=local). The seed
 * password comes from XMAIL_DEV_SEED_PASSWORD in the git-ignored .env and is never printed.
 */
import 'dotenv/config'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { resolveDatabaseTarget } from '../src/db/database-target'
import * as schema from '../src/db/schema'
import { resolveDevelopmentServerAuth } from '../src/lib/development-auth'
import { isLocalDevelopment } from '../src/lib/local-development'

process.env.NODE_ENV = 'development'
if (!isLocalDevelopment(process.env)) throw new Error('db:dev:setup only runs against the local development stack (XMAIL_DEV_SUPABASE_PROJECT_REF=local)')
const { databaseUrl } = resolveDatabaseTarget(process.env)
const auth = resolveDevelopmentServerAuth(process.env)
const password = process.env.XMAIL_DEV_SEED_PASSWORD?.trim()
if (!password || password.length < 10) throw new Error('Set XMAIL_DEV_SEED_PASSWORD (10+ characters) in .env first')

const BASELINE = 'supabase/dev-baseline/schema-082.sql'
const BASELINE_VERSION = '082'
// Reference rows that production received from migrations; the baseline has no rows.
const REFERENCE_MIGRATIONS = ['053_seed_cost_rates.sql', '055_seed_email_verification_rate.sql', '056_email_verification_rate_entry_tier.sql', '063_seed_native_inbox_rate.sql']

const sql = postgres(databaseUrl, { max: 1, onnotice: () => undefined })
const db = drizzle(sql, { schema })

async function buildSchema() {
    const [{ exists }] = await sql`SELECT to_regclass('public.users') IS NOT NULL AS exists`
    if (!exists) {
        console.log(`[dev-setup] creating the tables from ${BASELINE}`)
        const files = readdirSync('supabase/migrations').filter(file => /^\d{3}_.*\.sql$/.test(file) && file.slice(0, 3) <= BASELINE_VERSION).sort()
        await sql.begin(async transaction => {
            // postgres.js types drop the call signature on TransactionSql.
            const tx = transaction as unknown as postgres.Sql
            await tx`CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public`
            await tx.unsafe(readFileSync(BASELINE, 'utf8')).simple()
            await tx`SELECT set_config('search_path', 'public, extensions', true)`
            await tx`CREATE SCHEMA IF NOT EXISTS supabase_migrations`
            await tx`CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text PRIMARY KEY, name text, statements text[])`
            for (const file of files) {
                await tx`INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES (${file.slice(0, 3)}, ${file.slice(4, -4)}) ON CONFLICT DO NOTHING`
            }
            await tx`INSERT INTO system_integrations (id) VALUES ('default') ON CONFLICT DO NOTHING`
            await tx`INSERT INTO system_branding (id, company_name, application_name) VALUES ('default', 'Skale Club', 'Xmail') ON CONFLICT DO NOTHING`
        })
        await sql.unsafe('RESET ALL')
        for (const file of REFERENCE_MIGRATIONS) await sql.unsafe(readFileSync(`supabase/migrations/${file}`, 'utf8')).simple()
    }
    const pending = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/dev-migrations.ts', '--apply'], { stdio: 'inherit' })
    if (pending.status !== 0) throw new Error('Pending migrations failed')
}

const PEOPLE = [
    { email: 'admin@xmail.test', firstName: 'Alex', lastName: 'Admin', isAdmin: true },
    { email: 'member@xmail.test', firstName: 'Mia', lastName: 'Member', isAdmin: false },
]
const MAIL: Array<[from: string, address: string, subject: string, body: string, unread: boolean, starred: boolean]> = [
    ['Avery Stone', 'avery@northwind.example', 'Quote for the spring project', 'Hi Alex,\n\nCould you send the quote we discussed? We would like to start in April.\n\nAvery', true, true],
    ['Jordan Blake', 'jordan@bluebird.example', 'Re: Website copy', 'The new copy looks great. Two small changes are marked in the document.\n\nJordan', true, false],
    ['Casey Morgan', 'casey@sunnyside.example', 'Meeting on Thursday', 'Does 2 pm still work for you?\n\nCasey', true, false],
    ['Riley Quinn', 'riley@harbor.example', 'Invoice 1042', 'Please find the details of invoice 1042 below. Thank you!\n\nRiley', false, false],
    ['Taylor Brooks', 'taylor@maple.example', 'Welcome aboard', 'Happy to be working with you.\n\nTaylor', false, true],
    ['Drew Parker', 'drew@lakeside.example', 'Photos from the event', 'The photos are ready. Let me know which ones you prefer.\n\nDrew', false, false],
]
const LEADS: Array<[first: string, last: string, company: string, status: 'new' | 'contacted' | 'replied' | 'interested' | 'not_interested']> = [
    ['Nora', 'Hill', 'Cedar Dental', 'interested'], ['Owen', 'Price', 'Harbor Fitness', 'replied'], ['Lucy', 'Ward', 'Maple Bakery', 'contacted'],
    ['Eli', 'Fisher', 'Granite Roofing', 'contacted'], ['Ivy', 'Cole', 'Lakeside Yoga', 'new'], ['Max', 'Reed', 'Summit Plumbing', 'not_interested'],
]
const daysAgo = (days: number, hour = 14) => { const date = new Date(Date.now() - days * 86_400_000); date.setUTCHours(hour, 5 * days, 0, 0); return date }

async function seed() {
    const { encryptSecret } = await import('../src/server/lib/crypto')
    const admin = createClient(auth.url, auth.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin
    const listed = await admin.listUsers({ perPage: 200 })
    if (listed.error) throw listed.error

    const ids: string[] = []
    for (const person of PEOPLE) {
        const metadata = { firstName: person.firstName, lastName: person.lastName }
        const existing = (listed.data.users as Array<{ id: string; email?: string }>).find(user => user.email === person.email)
        const { data, error } = existing
            ? await admin.updateUserById(existing.id, { password, user_metadata: metadata })
            : await admin.createUser({ email: person.email, password, email_confirm: true, user_metadata: metadata })
        if (error || !data.user) throw error ?? new Error(`Could not create ${person.email}`)
        ids.push(data.user.id)
        await db.insert(schema.users).values({ ...person, id: data.user.id, emailVerified: true }).onConflictDoNothing()
    }
    const [adminId, memberId] = ids
    if (await db.query.organizations.findFirst({ where: eq(schema.organizations.slug, 'sample-studio') })) {
        console.log('[dev-setup] sample data already exists')
        return
    }

    await db.transaction(async tx => {
        const [org] = await tx.insert(schema.organizations).values({ name: 'Sample Studio', slug: 'sample-studio', ownerId: adminId, timezone: 'America/New_York' }).returning()
        await tx.insert(schema.organizationUsers).values([
            { organizationId: org.id, userId: adminId, role: 'admin' },
            { organizationId: org.id, userId: memberId, role: 'member' },
        ])
        await tx.insert(schema.domains).values({ organizationId: org.id, name: 'xmail.test', verificationToken: 'sample', verificationStatus: 'verified', verifiedAt: new Date() })

        // Native mailboxes are read from the database, so webmail works with no mail server.
        const placeholder = encryptSecret('sample')
        for (const [index, person] of PEOPLE.entries()) {
            const [mailbox] = await tx.insert(schema.mailboxes).values({
                userId: ids[index], email: person.email, displayName: `${person.firstName} ${person.lastName}`, isDefault: true, isNative: true,
                smtpHost: 'localhost', smtpUsername: person.email, smtpPasswordEncrypted: placeholder,
                imapHost: 'localhost', imapUsername: person.email, imapPasswordEncrypted: placeholder,
            }).returning()
            const inboxMail = index === 0 ? MAIL : MAIL.slice(3)
            const folders = [['INBOX', 'Inbox', 'inbox'], ['Sent', 'Sent', 'sent'], ['Drafts', 'Drafts', 'drafts'], ['Trash', 'Trash', 'trash'], ['Spam', 'Spam', 'spam']]
            const created = await tx.insert(schema.mailFolders).values(folders.map(([remoteId, name, type]) => ({
                mailboxId: mailbox.id, remoteId, name, type,
                ...(type === 'inbox' ? { totalCount: inboxMail.length, unreadCount: inboxMail.filter(mail => mail[4]).length, uidNext: inboxMail.length + 1 } : {}),
                ...(type === 'sent' ? { totalCount: 1, uidNext: 2 } : {}),
            }))).returning()
            const folder = (type: string) => created.find(item => item.type === type)!.id
            const to = [{ address: person.email, name: `${person.firstName} ${person.lastName}` }]
            await tx.insert(schema.mailMessages).values([
                ...inboxMail.map(([fromName, fromAddress, subject, plainBody, unread, isStarred], i) => ({
                    mailboxId: mailbox.id, folderId: folder('inbox'), messageId: `<in-${index}-${i}@xmail.test>`, subject, fromName, fromAddress, toAddresses: to,
                    plainBody, htmlBody: `<p>${plainBody.replace(/\n\n/g, '</p><p>')}</p>`, isRead: !unread, isStarred, remoteUid: i + 1, size: plainBody.length,
                    remoteDate: daysAgo(i), receivedAt: daysAgo(i),
                })),
                {
                    mailboxId: mailbox.id, folderId: folder('sent'), messageId: `<out-${index}@xmail.test>`, subject: 'Proposal', fromName: to[0].name, fromAddress: person.email,
                    toAddresses: [{ address: 'avery@northwind.example', name: 'Avery Stone' }], plainBody: 'The proposal is attached as we agreed.', htmlBody: '<p>The proposal is attached as we agreed.</p>',
                    isRead: true, remoteUid: 1, size: 40, remoteDate: daysAgo(7), receivedAt: daysAgo(7),
                },
            ])
            await tx.insert(schema.contacts).values(MAIL.map(([name, email]) => ({ userId: ids[index], email, firstName: name.split(' ')[0], lastName: name.split(' ')[1] })))
        }

        const [account] = await tx.insert(schema.emailAccounts).values({ organizationId: org.id, email: 'outreach@xmail.test', displayName: 'Alex from Sample Studio', provider: 'native', warmupEnabled: false, status: 'verified', verifiedAt: new Date() }).returning()
        const [list] = await tx.insert(schema.leadLists).values({ organizationId: org.id, name: 'Local businesses', description: 'Fictional leads', leadCount: LEADS.length }).returning()
        const leads = await tx.insert(schema.leads).values(LEADS.map(([firstName, lastName, companyName, status]) => ({
            organizationId: org.id, leadListId: list.id, firstName, lastName, companyName, status, source: 'sample',
            email: `${firstName.toLowerCase()}@${companyName.toLowerCase().replace(/\W+/g, '')}.example`,
        }))).returning()
        // Paused on purpose: nothing may look ready to send in development.
        const [campaign] = await tx.insert(schema.campaigns).values({ organizationId: org.id, name: 'Spring introduction', description: 'Sample campaign', status: 'paused', pausedReason: 'human', totalLeads: leads.length, leadsContacted: 4, totalReplies: 2, timezone: 'America/New_York' }).returning()
        const [sequence] = await tx.insert(schema.sequences).values({ campaignId: campaign.id, name: 'Main sequence' }).returning()
        await tx.insert(schema.sequenceSteps).values([
            { sequenceId: sequence.id, stepOrder: 1, subject: 'A quick idea for {{companyName}}', plainBody: 'Hi {{firstName}},\n\nI had an idea for {{companyName}}. Open to a short call?' },
            { sequenceId: sequence.id, stepOrder: 2, delayHours: 72, subject: 'Re: A quick idea', plainBody: 'Hi {{firstName}}, just checking in on my last note.' },
        ])
        await tx.insert(schema.campaignLeads).values(leads.map(lead => ({ campaignId: campaign.id, leadId: lead.id, assignedEmailAccountId: account.id, status: lead.status })))

        for (const [i, lead] of leads.slice(0, 2).entries()) {
            const subject = `A quick idea for ${lead.companyName}`
            const reply = i === 0 ? 'Sounds interesting. Can we talk on Friday?' : 'Thanks, please send more details.'
            const [conversation] = await tx.insert(schema.outreachConversations).values({
                organizationId: org.id, emailAccountId: account.id, leadId: lead.id, campaignId: campaign.id, threadKey: `sample-${i}`, normalizedSubject: subject.toLowerCase(),
                lastMessageAt: daysAgo(i + 1), lastInboundAt: daysAgo(i + 1), lastOutboundAt: daysAgo(i + 3), latestMessagePreview: reply,
            }).returning()
            const us = { address: account.email, name: account.displayName! }
            const them = { address: lead.email, name: `${lead.firstName} ${lead.lastName}` }
            const [, inbound] = await tx.insert(schema.outreachConversationMessages).values([
                { direction: 'outbound' as const, from: us, to: them, plainBody: `Hi ${lead.firstName}, I had an idea for ${lead.companyName}. Open to a short call?`, sentAt: daysAgo(i + 3) },
                { direction: 'inbound' as const, from: them, to: us, plainBody: reply, receivedAt: daysAgo(i + 1) },
            ].map(({ from, to, ...message }, n) => ({
                ...message, organizationId: org.id, conversationId: conversation.id, emailAccountId: account.id, provider: 'native' as const, sourceKey: `sample-${i}-${n}`,
                internetMessageId: `<sample-${i}-${n}@xmail.test>`, subject: n ? `Re: ${subject}` : subject, fromAddress: from.address, fromName: from.name, toAddresses: [to],
                classification: n ? 'reply' as const : 'other' as const,
            }))).returning()
            await tx.insert(schema.outreachConversationParticipants).values([
                { organizationId: org.id, conversationId: conversation.id, address: them.address, name: them.name, role: 'from' as const },
                { organizationId: org.id, conversationId: conversation.id, address: us.address, name: us.name, role: 'to' as const },
            ])
            await tx.update(schema.outreachConversations).set({ lastMessageId: inbound.id }).where(eq(schema.outreachConversations.id, conversation.id))
        }
    })
    console.log(`[dev-setup] created Sample Studio: ${PEOPLE.length} people, ${MAIL.length} messages, ${LEADS.length} leads, 1 paused campaign`)
}

buildSchema().then(seed).then(
    () => console.log('[dev-setup] ready'),
    error => { console.error('[dev-setup] failed:', error); process.exitCode = 1 },
).finally(() => sql.end())
