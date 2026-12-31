import {
    pgTable,
    uuid,
    text,
    timestamp,
    boolean,
    integer,
    bigint,
    pgSequence,
    numeric,
    jsonb,
    pgEnum,
    uniqueIndex,
    index,
    check,
    primaryKey,
} from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'
import { createInsertSchema, createSelectSchema } from 'drizzle-zod'

// Enums
export const userRoleEnum = pgEnum('user_role', ['admin', 'member', 'viewer'])
export const serverModeEnum = pgEnum('server_mode', ['live', 'development'])
export const serverSendModeEnum = pgEnum('server_send_mode', ['smtp', 'api', 'outlook'])
export const domainVerificationEnum = pgEnum('domain_verification', ['pending', 'verified', 'failed'])
export const messageStatusEnum = pgEnum('message_status', ['pending', 'queued', 'sent', 'delivered', 'bounced', 'held', 'failed'])
export const credentialTypeEnum = pgEnum('credential_type', ['smtp', 'api'])
export const outlookMailboxStatusEnum = pgEnum('outlook_mailbox_status', ['active', 'expired', 'revoked'])
export const routeModeEnum = pgEnum('route_mode', ['endpoint', 'hold', 'reject'])
export const webhookEventEnum = pgEnum('webhook_event', [
    'message_sent',
    'message_delivered',
    'message_bounced',
    'message_held',
    'message_opened',
    'link_clicked',
    'domain_verified',
    'spam_alert',
    'test'
])

// Users table
export const users = pgTable('users', {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    passwordHash: text('password_hash'),
    avatarUrl: text('avatar_url'),
    isAdmin: boolean('is_admin').default(false).notNull(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
    twoFactorSecret: text('two_factor_secret'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

// Additive identity pilot. Existing application UUIDs and SMTP/IMAP hashes are
// unchanged; provider contacts/claims never create memberships or platform roles.
export const identityUserControls = pgTable('xmail_identity_user_controls', {
    userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    sessionsValidAfter: timestamp('sessions_valid_after', { withTimezone: true }).default(sql`'epoch'::timestamptz`).notNull(),
    reviewSource: text('review_source').notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).defaultNow().notNull(),
})

export const identityBindings = pgTable('xmail_identity_bindings', {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: text('project_id').notNull(),
    subject: text('subject').notNull(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    proofReference: text('proof_reference').notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => ({
    projectSubjectUnique: uniqueIndex('xmail_identity_project_subject_unique').on(table.projectId, table.subject),
    userIndex: index('xmail_identity_bindings_user_idx').on(table.userId),
}))

export const identityOwnedSessions = pgTable('xmail_identity_owned_sessions', {
    tokenHash: text('token_hash').primaryKey(),
    bindingId: uuid('binding_id').notNull().references(() => identityBindings.id, { onDelete: 'cascade' }),
    authenticatedAt: bigint('authenticated_at', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, table => ({
    bindingIndex: index('xmail_identity_sessions_binding_idx').on(table.bindingId),
}))

export const identityBrowserChallenges = pgTable('xmail_identity_browser_challenges', {
    challengeHash: text('challenge_hash').primaryKey(),
    browserHash: text('browser_hash').notNull(),
    origin: text('origin').notNull(),
    operation: text('operation').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
}, table => ({ expiryIndex: index('xmail_identity_browser_challenges_expiry_idx').on(table.expiresAt) }))

// Organizations table
export const organizations = pgTable('organizations', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    timezone: text('timezone').default('UTC').notNull(),
    ownerId: uuid('owner_id').references(() => users.id).notNull(),
    outreachEnabled: boolean('outreach_enabled').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

// Organization users (membership)
export const organizationUsers = pgTable('organization_users', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    role: userRoleEnum('role').default('member').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgUserUnique: uniqueIndex('org_user_unique').on(table.organizationId, table.userId),
}))

// Domains table
export const domains = pgTable('domains', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    verificationToken: text('verification_token'),
    verificationMethod: text('verification_method').default('dns'),
    verificationStatus: domainVerificationEnum('verification_status').default('pending').notNull(),
    verifiedAt: timestamp('verified_at'),
    // DKIM
    dkimPrivateKey: text('dkim_private_key'),
    dkimPublicKey: text('dkim_public_key'),
    dkimSelector: text('dkim_selector').default('skaleclub'),
    dkimStatus: text('dkim_status').default('pending'),
    dkimError: text('dkim_error'),
    // SPF
    spfStatus: text('spf_status').default('pending'),
    spfError: text('spf_error'),
    // DMARC
    dmarcStatus: text('dmarc_status').default('pending'),
    dmarcError: text('dmarc_error'),
    // MX
    mxStatus: text('mx_status').default('pending'),
    mxError: text('mx_error'),
    // Return path
    returnPathStatus: text('return_path_status').default('pending'),
    returnPathError: text('return_path_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxDomainsOrganizationId: index('idx_domains_organization_id').on(table.organizationId),
}))

// Credentials table
export const credentials = pgTable('credentials', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    type: credentialTypeEnum('type').default('smtp').notNull(),
    key: text('key').notNull(),
    secretHash: text('secret_hash'),
    lastUsedAt: timestamp('last_used_at'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxCredentialsOrganizationId: index('idx_credentials_organization_id').on(table.organizationId),
}))

// Outlook mailboxes
export const outlookMailboxes = pgTable('outlook_mailboxes', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    microsoftUserId: text('microsoft_user_id').notNull(),
    tenantId: text('tenant_id'),
    scopes: jsonb('scopes').notNull().default([]),
    accessTokenEncrypted: text('access_token_encrypted').notNull(),
    refreshTokenEncrypted: text('refresh_token_encrypted').notNull(),
    tokenExpiresAt: timestamp('token_expires_at').notNull(),
    status: outlookMailboxStatusEnum('status').default('active').notNull(),
    lastSyncedAt: timestamp('last_synced_at'),
    lastSendAt: timestamp('last_send_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgEmailUnique: uniqueIndex('outlook_mailboxes_org_email_unique').on(table.organizationId, table.email),
    microsoftUserUnique: uniqueIndex('outlook_mailboxes_microsoft_user_unique').on(table.microsoftUserId),
    idxOutlookMailboxesOrganizationId: index('idx_outlook_mailboxes_organization_id').on(table.organizationId),
}))

// Routes table
export const routes = pgTable('routes', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    mode: routeModeEnum('mode').default('endpoint').notNull(),
    // Endpoint configurations
    smtpEndpointId: uuid('smtp_endpoint_id'),
    httpEndpointId: uuid('http_endpoint_id'),
    addressEndpointId: uuid('address_endpoint_id'),
    // Spam handling
    spamMode: text('spam_mode').default('mark'),
    spamThreshold: integer('spam_threshold').default(5),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxRoutesOrganizationId: index('idx_routes_organization_id').on(table.organizationId),
}))

// SMTP Endpoints
export const smtpEndpoints = pgTable('smtp_endpoints', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    hostname: text('hostname').notNull(),
    port: integer('port').default(25).notNull(),
    sslMode: text('ssl_mode').default('auto').notNull(),
    username: text('username'),
    password: text('password'),
    passwordEncrypted: text('password_encrypted'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxSmtpEndpointsOrganizationId: index('idx_smtp_endpoints_organization_id').on(table.organizationId),
}))

// HTTP Endpoints
export const httpEndpoints = pgTable('http_endpoints', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    method: text('method').default('POST').notNull(),
    headers: jsonb('headers').default({}),
    includeOriginal: boolean('include_original').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxHttpEndpointsOrganizationId: index('idx_http_endpoints_organization_id').on(table.organizationId),
}))

// Address Endpoints
export const addressEndpoints = pgTable('address_endpoints', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    emailAddress: text('email_address').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxAddressEndpointsOrganizationId: index('idx_address_endpoints_organization_id').on(table.organizationId),
}))

// Messages table
export const messages = pgTable('messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    // Message identification
    messageId: text('message_id'),
    token: text('token').notNull(),
    // Direction
    direction: text('direction').notNull(), // 'incoming' | 'outgoing'
    // Sender/Recipient
    fromAddress: text('from_address').notNull(),
    fromName: text('from_name'),
    toAddresses: jsonb('to_addresses').notNull().default([]),
    ccAddresses: jsonb('cc_addresses').default([]),
    bccAddresses: jsonb('bcc_addresses').default([]),
    // Content
    subject: text('subject'),
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    attachments: jsonb('attachments').default([]),
    headers: jsonb('headers').default({}),
    // Status
    status: messageStatusEnum('status').default('pending').notNull(),
    held: boolean('held').default(false).notNull(),
    holdExpiry: timestamp('hold_expiry'),
    heldReason: text('held_reason'),
    // Tracking
    spamScore: integer('spam_score'),
    spamChecks: jsonb('spam_checks').default([]),
    // Timestamps
    sentAt: timestamp('sent_at'),
    deliveredAt: timestamp('delivered_at'),
    bouncedAt: timestamp('bounced_at'),
    openedAt: timestamp('opened_at'),
    clickedAt: timestamp('clicked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxMessagesOrganizationId: index('idx_messages_organization_id').on(table.organizationId),
    idxMessagesOrgStatus: index('idx_messages_org_status').on(table.organizationId, table.status),
    idxMessagesToken: index('idx_messages_token').on(table.token),
}))

// Message deliveries
export const deliveries = pgTable('deliveries', {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id').references(() => messages.id).notNull(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    // Recipient
    rcptTo: text('rcpt_to').notNull(),
    // Status
    status: messageStatusEnum('status').default('pending').notNull(),
    // Details
    details: text('details'),
    output: text('output'),
    sentWithSsl: boolean('sent_with_ssl').default(false),
    // Timestamps
    sentAt: timestamp('sent_at'),
    deliveredAt: timestamp('delivered_at'),
    bouncedAt: timestamp('bounced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idxDeliveriesMessageId: index('idx_deliveries_message_id').on(table.messageId),
    idxDeliveriesOrganizationId: index('idx_deliveries_organization_id').on(table.organizationId),
}))

// Webhooks table
export const webhooks = pgTable('webhooks', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    secret: text('secret'),
    active: boolean('active').default(true).notNull(),
    events: jsonb('events').notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxWebhooksOrganizationId: index('idx_webhooks_organization_id').on(table.organizationId),
}))

// Webhook requests log
export const webhookRequests = pgTable('webhook_requests', {
    id: uuid('id').primaryKey().defaultRandom(),
    webhookId: uuid('webhook_id').references(() => webhooks.id).notNull(),
    event: webhookEventEnum('event').notNull(),
    payload: jsonb('payload').notNull(),
    responseCode: integer('response_code'),
    responseBody: text('response_body'),
    success: boolean('success').default(false).notNull(),
    attempts: integer('attempts').default(1).notNull(),
    error: text('error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idxWebhookRequestsWebhookId: index('idx_webhook_requests_webhook_id').on(table.webhookId),
}))

// Email templates
export const templates = pgTable('templates', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    subject: text('subject').notNull(),
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    variables: jsonb('variables').default([]), // list of template variable names
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgSlugUnique: uniqueIndex('template_org_slug_unique').on(table.organizationId, table.slug),
    idxTemplatesOrganizationId: index('idx_templates_organization_id').on(table.organizationId),
}))

// Track domains (for open/click tracking)
export const trackDomains = pgTable('track_domains', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    domain: text('domain').notNull(),
    verificationToken: text('verification_token'),
    verificationStatus: domainVerificationEnum('verification_status').default('pending').notNull(),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxTrackDomainsOrganizationId: index('idx_track_domains_organization_id').on(table.organizationId),
}))

// Suppression list
export const suppressions = pgTable('suppressions', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    emailAddress: text('email_address').notNull(),
    // Provenance of the suppression — constrained at DB layer (see migration 020).
    source: text('source').notNull().default('manual'), // 'bounce' | 'complaint' | 'unsubscribe' | 'manual'
    reason: text('reason').notNull(), // 'bounce', 'complaint', 'manual' (free-text reason; superseded by source going forward but kept for compat)
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgEmailUnique: uniqueIndex('suppression_org_email_unique').on(table.organizationId, table.emailAddress),
    idxSuppressionsOrganizationId: index('idx_suppressions_organization_id').on(table.organizationId),
}))

// Statistics (aggregated)
export const statistics = pgTable('statistics', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    date: timestamp('date').notNull(),
    // Counts
    messagesSent: integer('messages_sent').default(0).notNull(),
    messagesDelivered: integer('messages_delivered').default(0).notNull(),
    messagesBounced: integer('messages_bounced').default(0).notNull(),
    messagesHeld: integer('messages_held').default(0).notNull(),
    messagesOpened: integer('messages_opened').default(0).notNull(),
    linksClicked: integer('links_clicked').default(0).notNull(),
    // Incoming
    messagesIncoming: integer('messages_incoming').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgDateUnique: uniqueIndex('stats_org_date_unique').on(table.organizationId, table.date),
    idxStatisticsOrganizationId: index('idx_statistics_organization_id').on(table.organizationId),
}))

export const systemBranding = pgTable('system_branding', {
    id: text('id').primaryKey().default('default'),
    companyName: text('company_name').notNull().default(''),
    applicationName: text('application_name').notNull().default('Mail Platform'),
    logoStorage: text('logo_storage'),
    faviconStorage: text('favicon_storage'),
    mailHost: text('mail_host'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

export const systemIntegrations = pgTable('system_integrations', {
    id: text('id').primaryKey().$defaultFn(() => 'default'),
    telegramBotToken: text('telegram_bot_token'),       // encrypted
    telegramChatId: text('telegram_chat_id'),           // plaintext
    // Migration 075: optional second chat for outreach alerts (prospect replies + approval cards).
    // NULL = outreach alerts go to telegram_chat_id. The thread id only applies to this chat.
    telegramOutreachChatId: text('telegram_outreach_chat_id'),
    telegramOutreachThreadId: text('telegram_outreach_thread_id'),
    telegramEnabled: boolean('telegram_enabled').default(false).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})
export type SystemIntegrations = typeof systemIntegrations.$inferSelect

// Relations
export const usersRelations = relations(users, ({ many }) => ({
    organizations: many(organizationUsers),
}))

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
    owner: one(users, {
        fields: [organizations.ownerId],
        references: [users.id],
    }),
    members: many(organizationUsers),
    domains: many(domains),
    credentials: many(credentials),
    routes: many(routes),
    messages: many(messages),
    webhooks: many(webhooks),
    smtpEndpoints: many(smtpEndpoints),
    httpEndpoints: many(httpEndpoints),
    addressEndpoints: many(addressEndpoints),
    outlookMailboxes: many(outlookMailboxes),
    trackDomains: many(trackDomains),
    suppressions: many(suppressions),
    statistics: many(statistics),
    templates: many(templates),
}))

export const organizationUsersRelations = relations(organizationUsers, ({ one }) => ({
    organization: one(organizations, {
        fields: [organizationUsers.organizationId],
        references: [organizations.id],
    }),
    user: one(users, {
        fields: [organizationUsers.userId],
        references: [users.id],
    }),
}))

export const domainsRelations = relations(domains, ({ one }) => ({
    organization: one(organizations, {
        fields: [domains.organizationId],
        references: [organizations.id],
    }),
}))

export const credentialsRelations = relations(credentials, ({ one }) => ({
    organization: one(organizations, {
        fields: [credentials.organizationId],
        references: [organizations.id],
    }),
}))

export const outlookMailboxesRelations = relations(outlookMailboxes, ({ one }) => ({
    organization: one(organizations, {
        fields: [outlookMailboxes.organizationId],
        references: [organizations.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outlookMailboxes.id],
        references: [emailAccounts.outlookMailboxId],
    }),
}))

export const routesRelations = relations(routes, ({ one }) => ({
    organization: one(organizations, {
        fields: [routes.organizationId],
        references: [organizations.id],
    }),
    smtpEndpoint: one(smtpEndpoints, {
        fields: [routes.smtpEndpointId],
        references: [smtpEndpoints.id],
    }),
    httpEndpoint: one(httpEndpoints, {
        fields: [routes.httpEndpointId],
        references: [httpEndpoints.id],
    }),
    addressEndpoint: one(addressEndpoints, {
        fields: [routes.addressEndpointId],
        references: [addressEndpoints.id],
    }),
}))

export const messagesRelations = relations(messages, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [messages.organizationId],
        references: [organizations.id],
    }),
    deliveries: many(deliveries),
}))

export const deliveriesRelations = relations(deliveries, ({ one }) => ({
    message: one(messages, {
        fields: [deliveries.messageId],
        references: [messages.id],
    }),
    organization: one(organizations, {
        fields: [deliveries.organizationId],
        references: [organizations.id],
    }),
}))

export const webhooksRelations = relations(webhooks, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [webhooks.organizationId],
        references: [organizations.id],
    }),
    requests: many(webhookRequests),
}))

export const webhookRequestsRelations = relations(webhookRequests, ({ one }) => ({
    webhook: one(webhooks, {
        fields: [webhookRequests.webhookId],
        references: [webhooks.id],
    }),
}))

export const templatesRelations = relations(templates, ({ one }) => ({
    organization: one(organizations, {
        fields: [templates.organizationId],
        references: [organizations.id],
    }),
}))

export const trackDomainsRelations = relations(trackDomains, ({ one }) => ({
    organization: one(organizations, {
        fields: [trackDomains.organizationId],
        references: [organizations.id],
    }),
}))

export const suppressionsRelations = relations(suppressions, ({ one }) => ({
    organization: one(organizations, {
        fields: [suppressions.organizationId],
        references: [organizations.id],
    }),
}))

export const statisticsRelations = relations(statistics, ({ one }) => ({
    organization: one(organizations, {
        fields: [statistics.organizationId],
        references: [organizations.id],
    }),
}))

export const smtpEndpointsRelations = relations(smtpEndpoints, ({ one }) => ({
    organization: one(organizations, {
        fields: [smtpEndpoints.organizationId],
        references: [organizations.id],
    }),
}))

export const httpEndpointsRelations = relations(httpEndpoints, ({ one }) => ({
    organization: one(organizations, {
        fields: [httpEndpoints.organizationId],
        references: [organizations.id],
    }),
}))

export const addressEndpointsRelations = relations(addressEndpoints, ({ one }) => ({
    organization: one(organizations, {
        fields: [addressEndpoints.organizationId],
        references: [organizations.id],
    }),
}))

// Zod schemas for validation
export const insertUserSchema = createInsertSchema(users)
export const selectUserSchema = createSelectSchema(users)

export const insertOrganizationSchema = createInsertSchema(organizations)
export const selectOrganizationSchema = createSelectSchema(organizations)

export const insertDomainSchema = createInsertSchema(domains)
export const selectDomainSchema = createSelectSchema(domains)

export const insertCredentialSchema = createInsertSchema(credentials)
export const selectCredentialSchema = createSelectSchema(credentials)

export const insertOutlookMailboxSchema = createInsertSchema(outlookMailboxes)
export const selectOutlookMailboxSchema = createSelectSchema(outlookMailboxes)

export const insertRouteSchema = createInsertSchema(routes)
export const selectRouteSchema = createSelectSchema(routes)

export const insertMessageSchema = createInsertSchema(messages)
export const selectMessageSchema = createSelectSchema(messages)

export const insertWebhookSchema = createInsertSchema(webhooks)
export const selectWebhookSchema = createSelectSchema(webhooks)

export const insertTemplateSchema = createInsertSchema(templates)
export const selectTemplateSchema = createSelectSchema(templates)

// Types
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert

export type Organization = typeof organizations.$inferSelect
export type NewOrganization = typeof organizations.$inferInsert

export type OrganizationUser = typeof organizationUsers.$inferSelect
export type NewOrganizationUser = typeof organizationUsers.$inferInsert

export type Domain = typeof domains.$inferSelect
export type NewDomain = typeof domains.$inferInsert

export type Credential = typeof credentials.$inferSelect
export type NewCredential = typeof credentials.$inferInsert

export type OutlookMailbox = typeof outlookMailboxes.$inferSelect
export type NewOutlookMailbox = typeof outlookMailboxes.$inferInsert

export type Route = typeof routes.$inferSelect
export type NewRoute = typeof routes.$inferInsert

export type Message = typeof messages.$inferSelect
export type NewMessage = typeof messages.$inferInsert

export type Delivery = typeof deliveries.$inferSelect
export type NewDelivery = typeof deliveries.$inferInsert

export type Webhook = typeof webhooks.$inferSelect
export type NewWebhook = typeof webhooks.$inferInsert

export type WebhookRequest = typeof webhookRequests.$inferSelect
export type NewWebhookRequest = typeof webhookRequests.$inferInsert

export type Suppression = typeof suppressions.$inferSelect
export type NewSuppression = typeof suppressions.$inferInsert

export type Statistic = typeof statistics.$inferSelect
export type NewStatistic = typeof statistics.$inferInsert

export type Template = typeof templates.$inferSelect
export type NewTemplate = typeof templates.$inferInsert

// ============================================
// OUTREACH MODULE SCHEMA (Instantly/SmartLead-like)
// ============================================

// Campaign status enum
export const campaignStatusEnum = pgEnum('campaign_status', ['draft', 'active', 'paused', 'completed', 'archived'])

// Lead status enum
export const leadStatusEnum = pgEnum('lead_status', ['new', 'contacted', 'replied', 'interested', 'not_interested', 'bounced', 'unsubscribed'])

// Email account status enum
export const emailAccountStatusEnum = pgEnum('email_account_status', ['pending', 'verified', 'failed', 'paused'])

// Sequence step type enum
export const sequenceStepTypeEnum = pgEnum('sequence_step_type', ['email', 'delay', 'condition'])

// Email account provider enum
// CREATE TYPE lives only in drizzle/archive/0000_dear_wolverine.sql (the genesis DDL,
// never applied by supabase/migrations); migration 032 only ever ALTERs it. A fresh DB
// gets the type itself from supabase/migrations/066_reconcile_unique_indexes_and_enums.sql.
export const emailProviderEnum = pgEnum('email_provider', ['smtp', 'outlook', 'native'])

// Email Accounts (Inboxes for sending outreach emails)
export const emailAccounts = pgTable('email_accounts', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    // Account details
    email: text('email').notNull(),
    displayName: text('display_name'),
    provider: emailProviderEnum('provider').default('smtp').notNull(),
    // Sourcing vendor for this mailbox: manual paste, IceMail, Primeforge, ... (migration 033).
    // Distinct from `provider` above, which is the SENDING mechanism (SMTP vs Outlook OAuth).
    mailboxProvider: text('mailbox_provider').default('manual').notNull(),
    // External reference on the vendor side (mailbox id) for warmup sync / re-provisioning.
    providerRef: text('provider_ref'),
    outlookMailboxId: uuid('outlook_mailbox_id').references(() => outlookMailboxes.id),
    // SMTP settings (optional for OAuth providers)
    smtpHost: text('smtp_host'),
    smtpPort: integer('smtp_port').default(587),
    smtpUsername: text('smtp_username'),
    smtpPassword: text('smtp_password'),
    smtpSecure: boolean('smtp_secure').default(true),
    // IMAP settings (for reply tracking)
    imapHost: text('imap_host'),
    imapPort: integer('imap_port').default(993),
    imapUsername: text('imap_username'),
    imapPassword: text('imap_password'),
    imapSecure: boolean('imap_secure').default(true),
    // Sending limits (warm-up and daily limits)
    dailySendLimit: integer('daily_send_limit').default(50).notNull(),
    currentDailySent: integer('current_daily_sent').default(0).notNull(),
    minMinutesBetweenEmails: integer('min_minutes_between_emails').default(5).notNull(),
    maxMinutesBetweenEmails: integer('max_minutes_between_emails').default(30).notNull(),
    // Warm-up settings
    warmupEnabled: boolean('warmup_enabled').default(true).notNull(),
    warmupDays: integer('warmup_days').default(14).notNull(),
    warmupCurrentDay: integer('warmup_current_day').default(0).notNull(),
    // Migration 051. `warmupCurrentDay` counts days on which this mailbox actually SENT, so a
    // mailbox warmed by an external vendor (whose traffic never touches Xmail) would sit at day 0
    // forever. warmupSource records who is doing the warming ('internal' = this account joins the
    // in-platform warm-up mesh) and the attestation columns let a human vouch for warm-up that
    // happened outside this system, auditably.
    warmupSource: text('warmup_source').$type<'none' | 'internal' | 'vendor' | 'provider'>().default('none').notNull(),
    /** Mailbox exists ONLY for warming: campaign enrollment and activation must reject it. */
    warmupOnly: boolean('warmup_only').default(false).notNull(),
    warmupStartedAt: timestamp('warmup_started_at'),
    /** Warm-up sends today. Separate from currentDailySent: warming must not eat campaign quota. */
    warmupSentToday: integer('warmup_sent_today').default(0).notNull(),
    warmupAttestedAt: timestamp('warmup_attested_at'),
    warmupAttestedBy: uuid('warmup_attested_by').references(() => users.id),
    // Status
    status: emailAccountStatusEnum('status').default('pending').notNull(),
    lastError: text('last_error'),
    lastSyncAt: timestamp('last_sync_at'),
    verifiedAt: timestamp('verified_at'),
    // Tracking
    totalSent: integer('total_sent').default(0).notNull(),
    totalOpens: integer('total_opens').default(0).notNull(),
    totalClicks: integer('total_clicks').default(0).notNull(),
    totalReplies: integer('total_replies').default(0).notNull(),
    totalBounces: integer('total_bounces').default(0).notNull(),
    lastSentAt: timestamp('last_sent_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgEmailUnique: uniqueIndex('email_account_org_email_unique').on(table.organizationId, table.email),
    idxEmailAccountsOrganizationId: index('idx_email_accounts_organization_id').on(table.organizationId),
    idxEmailAccountsOutlookMailboxId: index('idx_email_accounts_outlook_mailbox_id').on(table.outlookMailboxId),
}))

// Lead Lists (groups of leads)
export const leadLists = pgTable('lead_lists', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    color: text('color').default('#3B82F6'),
    leadCount: integer('lead_count').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxLeadListsOrganizationId: index('idx_lead_lists_organization_id').on(table.organizationId),
}))

// Leads (Prospects)
export const leads = pgTable('leads', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    // Contact info
    email: text('email').notNull(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    companyName: text('company_name'),
    companySize: text('company_size'),
    industry: text('industry'),
    title: text('title'),
    website: text('website'),
    linkedinUrl: text('linkedin_url'),
    phone: text('phone'),
    location: text('location'),
    // Custom fields (JSON)
    customFields: jsonb('custom_fields').default({}),
    // Status
    status: leadStatusEnum('status').default('new').notNull(),
    // Source tracking
    source: text('source'),
    leadListId: uuid('lead_list_id').references(() => leadLists.id),
    // Provider-neutral enrichment and ICP qualification (migration 046)
    emailVerificationStatus: text('email_verification_status')
        .$type<'unknown' | 'verified' | 'likely' | 'unavailable' | 'invalid'>().default('unknown').notNull(),
    emailVerificationProvider: text('email_verification_provider'),
    emailVerifiedAt: timestamp('email_verified_at'),
    icpScore: integer('icp_score'),
    icpTier: text('icp_tier').$type<'a' | 'b' | 'c' | 'disqualified'>(),
    icpScoreBreakdown: jsonb('icp_score_breakdown').$type<Record<string, unknown>>().default({}).notNull(),
    enrichedAt: timestamp('enriched_at'),
    // Engagement tracking
    totalEmailsSent: integer('total_emails_sent').default(0).notNull(),
    totalOpens: integer('total_opens').default(0).notNull(),
    totalClicks: integer('total_clicks').default(0).notNull(),
    totalReplies: integer('total_replies').default(0).notNull(),
    lastContactedAt: timestamp('last_contacted_at'),
    lastRepliedAt: timestamp('last_replied_at'),
    // Opt-out
    unsubscribedAt: timestamp('unsubscribed_at'),
    unsubscribedReason: text('unsubscribed_reason'),
    // Timestamps
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    // Created by drizzle/archive/0000_dear_wolverine.sql historically; no numbered
    // migration re-created it until supabase/migrations/066_reconcile_unique_indexes_and_enums.sql.
    orgEmailUnique: uniqueIndex('lead_org_email_unique').on(table.organizationId, table.email),
    idxLeadsOrganizationId: index('idx_leads_organization_id').on(table.organizationId),
    idxLeadsLeadListId: index('idx_leads_lead_list_id').on(table.leadListId),
    idxOrgIcpScore: index('idx_leads_org_icp_score').on(table.organizationId, table.icpScore),
    emailVerificationStatusCheck: check('leads_email_verification_status_check', sql`${table.emailVerificationStatus} IN ('unknown', 'verified', 'likely', 'unavailable', 'invalid')`),
    icpScoreCheck: check('leads_icp_score_check', sql`${table.icpScore} IS NULL OR (${table.icpScore} >= 0 AND ${table.icpScore} <= 100)`),
    icpTierCheck: check('leads_icp_tier_check', sql`${table.icpTier} IS NULL OR ${table.icpTier} IN ('a', 'b', 'c', 'disqualified')`),
}))

// Campaigns
export const campaigns = pgTable('campaigns', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    // Basic info
    name: text('name').notNull(),
    description: text('description'),
    // Settings
    status: campaignStatusEnum('status').default('draft').notNull(),
    // BCP-47 language used to resolve multilingual personalization fields.
    contentLanguage: text('content_language').default('en').notNull(),
    // Sender settings
    fromName: text('from_name'),
    replyToEmail: text('reply_to_email'),
    // Schedule settings
    timezone: text('timezone').default('UTC').notNull(),
    sendOnWeekends: boolean('send_on_weekends').default(false).notNull(),
    sendStartTime: text('send_start_time').default('09:00').notNull(), // HH:mm
    sendEndTime: text('send_end_time').default('17:00').notNull(), // HH:mm
    // Tracking settings
    trackOpens: boolean('track_opens').default(true).notNull(),
    trackClicks: boolean('track_clicks').default(true).notNull(),
    // Agentic follow-up (P001/P002, migration 034) — legacy direct-send path, OFF by default.
    agenticFollowupEnabled: boolean('agentic_followup_enabled').default(false).notNull(),
    maxFollowUps: integer('max_follow_ups').default(2).notNull(),
    // Phase 23 (AI-03, migration 043): per-campaign AI autonomy opt-in — OFF by default.
    // EFFECTIVE autonomy is the INTERSECTION of this flag AND outreach_ai_settings.autonomous_enabled
    // AND a clear org kill switch AND the Phase 18 delivery policy. This flag alone never sends.
    aiAutonomousEnabled: boolean('ai_autonomous_enabled').default(false).notNull(),
    // Agent-created drafts are idempotent per credential. The SQL migration owns the FK to
    // outreach_agent_credentials because that table is declared later in this TypeScript file.
    agentCredentialId: uuid('agent_credential_id'),
    agentIdempotencyKey: text('agent_idempotency_key'),
    activationApprovalId: uuid('activation_approval_id'),
    // Statistics (cached)
    totalLeads: integer('total_leads').default(0).notNull(),
    leadsContacted: integer('leads_contacted').default(0).notNull(),
    totalOpens: integer('total_opens').default(0).notNull(),
    totalClicks: integer('total_clicks').default(0).notNull(),
    totalReplies: integer('total_replies').default(0).notNull(),
    totalBounces: integer('total_bounces').default(0).notNull(),
    totalUnsubscribes: integer('total_unsubscribes').default(0).notNull(),
    // Timestamps
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    pausedAt: timestamp('paused_at'),
    pausedReason: text('paused_reason').$type<'human' | 'agent' | 'bounce_rate' | 'unsubscribe_rate'>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxCampaignsOrganizationId: index('idx_campaigns_organization_id').on(table.organizationId),
    agentDraftIdempotencyUnique: uniqueIndex('campaigns_agent_draft_idempotency_unique').on(
        table.organizationId,
        table.agentCredentialId,
        table.agentIdempotencyKey,
    ),
}))

// Sequences (email sequences for campaigns)
export const sequences = pgTable('sequences', {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxSequencesCampaignId: index('idx_sequences_campaign_id').on(table.campaignId),
    // Phase 20 (CONS-01, migration 040): exactly one canonical sequence per campaign.
    sequencesCampaignIdUnique: uniqueIndex('sequences_campaign_id_unique').on(table.campaignId),
}))

// Sequence Steps (individual emails in a sequence)
export const sequenceSteps = pgTable('sequence_steps', {
    id: uuid('id').primaryKey().defaultRandom(),
    sequenceId: uuid('sequence_id').references(() => sequences.id, { onDelete: 'cascade' }).notNull(),
    // Step order
    stepOrder: integer('step_order').notNull(),
    // Type
    type: sequenceStepTypeEnum('type').default('email').notNull(),
    // Delay before this step (in hours)
    delayHours: integer('delay_hours').default(0).notNull(),
    // Optional upper bound (migration 070): when set, the wait is a uniform random time in
    // [delay_hours, delay_hours_max]. NULL = fixed delay.
    delayHoursMax: integer('delay_hours_max'),
    // Email content
    subject: text('subject'),
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    // A/B testing
    subjectB: text('subject_b'),
    plainBodyB: text('plain_body_b'),
    htmlBodyB: text('html_body_b'),
    abTestEnabled: boolean('ab_test_enabled').default(false).notNull(),
    abTestPercentage: integer('ab_test_percentage').default(50), // percentage for variant A
    // Statistics
    totalSent: integer('total_sent').default(0).notNull(),
    totalOpens: integer('total_opens').default(0).notNull(),
    totalClicks: integer('total_clicks').default(0).notNull(),
    totalReplies: integer('total_replies').default(0).notNull(),
    // Timestamps
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    sequenceOrderUnique: uniqueIndex('sequence_step_order_unique').on(table.sequenceId, table.stepOrder),
    idxSequenceStepsSequenceId: index('idx_sequence_steps_sequence_id').on(table.sequenceId),
    sequenceStepsDelayHoursPositive: check('sequence_steps_delay_hours_positive', sql`${table.delayHours} >= 0`),
    sequenceStepsDelayHoursMaxValid: check(
        'sequence_steps_delay_hours_max_valid',
        sql`${table.delayHoursMax} IS NULL OR ${table.delayHoursMax} >= ${table.delayHours}`,
    ),
    sequenceStepsOrderPositive: check('sequence_steps_order_positive', sql`${table.stepOrder} >= 1`),
    // Phase 20 (CONS-07, migration 040): step-content and A/B invariants reconciled with Zod + SQL.
    sequenceStepsAbTestPercentageBounds: check(
        'sequence_steps_ab_test_percentage_bounds',
        sql`${table.abTestPercentage} IS NULL OR (${table.abTestPercentage} >= 0 AND ${table.abTestPercentage} <= 100)`,
    ),
    // Migration 074: a follow-up (step_order > 1) may leave the subject blank to be sent as a reply in
    // the same thread. Whether a blank one is the FIRST email step is checked in code.
    sequenceStepsContentValid: check(
        'sequence_steps_content_valid',
        sql`(
            ${table.type} = 'email'
            AND ${table.subject} IS NOT NULL AND (btrim(${table.subject}) <> '' OR ${table.stepOrder} > 1)
            AND (
                (${table.plainBody} IS NOT NULL AND btrim(${table.plainBody}) <> '')
                OR (${table.htmlBody} IS NOT NULL AND btrim(${table.htmlBody}) <> '')
            )
        ) OR (
            ${table.type} <> 'email'
            AND ${table.subject} IS NULL AND ${table.plainBody} IS NULL AND ${table.htmlBody} IS NULL
            AND ${table.subjectB} IS NULL AND ${table.plainBodyB} IS NULL AND ${table.htmlBodyB} IS NULL
        )`,
    ),
}))

// Campaign Leads (junction table - leads assigned to campaigns)
export const campaignLeads = pgTable('campaign_leads', {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }).notNull(),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'cascade' }).notNull(),
    // Assignment
    assignedEmailAccountId: uuid('assigned_email_account_id').references(() => emailAccounts.id),
    // Progress
    currentStepId: uuid('current_step_id').references(() => sequenceSteps.id, { onDelete: 'set null' }),
    currentStepOrder: integer('current_step_order').default(0).notNull(),
    // Status
    status: leadStatusEnum('status').default('new').notNull(),
    // Next scheduled action
    nextScheduledAt: timestamp('next_scheduled_at'),
    // Agentic follow-up (P001/P002, migration 034)
    nextFollowUpAt: timestamp('next_follow_up_at'),
    followUpCount: integer('follow_up_count').default(0).notNull(),
    lastReplyMessageId: text('last_reply_message_id'),
    lastReplyText: text('last_reply_text'),
    lastReplyAt: timestamp('last_reply_at'),
    // Tracking for this specific campaign/lead combination
    totalOpens: integer('total_opens').default(0).notNull(),
    totalClicks: integer('total_clicks').default(0).notNull(),
    totalReplies: integer('total_replies').default(0).notNull(),
    // Timestamps
    firstContactedAt: timestamp('first_contacted_at'),
    lastContactedAt: timestamp('last_contacted_at'),
    lastRepliedAt: timestamp('last_replied_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    // Same drift as leads.orgEmailUnique above — genesis-only until
    // supabase/migrations/066_reconcile_unique_indexes_and_enums.sql.
    campaignLeadUnique: uniqueIndex('campaign_lead_unique').on(table.campaignId, table.leadId),
    idxCampaignLeadsCampaignId: index('idx_campaign_leads_campaign_id').on(table.campaignId),
    idxCampaignLeadsLeadId: index('idx_campaign_leads_lead_id').on(table.leadId),
    idxCampaignLeadsAssignedEmailAccountId: index('idx_campaign_leads_assigned_email_account_id').on(table.assignedEmailAccountId),
    idxCampaignLeadsCurrentStepId: index('idx_campaign_leads_current_step_id').on(table.currentStepId),
    idxCampaignLeadsCampaignStatus: index('idx_campaign_leads_campaign_status').on(table.campaignId, table.status),
    idxCampaignLeadsNextScheduled: index('idx_campaign_leads_next_scheduled').on(table.nextScheduledAt),
    idxCampaignLeadsNextFollowUp: index('idx_campaign_leads_next_follow_up').on(table.nextFollowUpAt),
}))

// Outreach Emails (sent emails from campaigns)
export const outreachEmails = pgTable('outreach_emails', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    origin: text('origin').default('campaign').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    toAddress: text('to_address').notNull(),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
    campaignLeadId: uuid('campaign_lead_id').references(() => campaignLeads.id, { onDelete: 'cascade' }),
    sequenceStepId: uuid('sequence_step_id').references(() => sequenceSteps.id, { onDelete: 'cascade' }),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    // Message details
    messageId: text('message_id'), // RFC 2822 Message-ID
    // Stateless HMAC-signed tracking token (see src/server/lib/outreach-tokens.ts in Plan 14-05)
    trackingToken: text('tracking_token'),
    // Content sent
    subject: text('subject').notNull(),
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    // A/B variant
    abVariant: text('ab_variant'), // 'a' or 'b'
    // Tracking
    sentAt: timestamp('sent_at'),
    deliveredAt: timestamp('delivered_at'),
    openedAt: timestamp('opened_at'),
    openedCount: integer('opened_count').default(0).notNull(),
    clickedAt: timestamp('clicked_at'),
    clickedCount: integer('clicked_count').default(0).notNull(),
    repliedAt: timestamp('replied_at'),
    bouncedAt: timestamp('bounced_at'),
    bounceReason: text('bounce_reason'),
    unsubscribedAt: timestamp('unsubscribed_at'),
    // Status
    status: messageStatusEnum('status').default('pending').notNull(),
    attemptCount: integer('attempt_count').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(3).notNull(),
    nextAttemptAt: timestamp('next_attempt_at'),
    leaseToken: uuid('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    dispatchStartedAt: timestamp('dispatch_started_at'),
    lastAttemptAt: timestamp('last_attempt_at'),
    lastErrorCode: text('last_error_code'),
    inReplyTo: text('in_reply_to'),
    messageReferences: text('message_references'),
    capacityReservedAt: timestamp('capacity_reserved_at'),
    capacityReleasedAt: timestamp('capacity_released_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    campaignLeadStepUnique: uniqueIndex('outreach_emails_campaign_lead_step_unique').on(table.campaignLeadId, table.sequenceStepId),
    organizationIdempotencyUnique: uniqueIndex('outreach_emails_org_idempotency_unique').on(table.organizationId, table.idempotencyKey),
    trackingTokenUnique: uniqueIndex('outreach_emails_tracking_token_unique').on(table.trackingToken),
    idxOutreachEmailsOrganizationId: index('idx_outreach_emails_organization_id').on(table.organizationId),
    idxOutreachEmailsCampaignId: index('idx_outreach_emails_campaign_id').on(table.campaignId),
    idxOutreachEmailsCampaignLeadId: index('idx_outreach_emails_campaign_lead_id').on(table.campaignLeadId),
    idxOutreachEmailsSequenceStepId: index('idx_outreach_emails_sequence_step_id').on(table.sequenceStepId),
    idxOutreachEmailsEmailAccountId: index('idx_outreach_emails_email_account_id').on(table.emailAccountId),
    // Reply/bounce processors look up sent mail by message_id (migration 032).
    idxOutreachEmailsMessageId: index('idx_outreach_emails_message_id').on(table.messageId),
    // Phase 17 — every aggregate query in the health endpoint filters on
    // (sent_at >= window AND status = ?). Composite index makes those scans
    // index-only for the common 1h/24h/7d rolling windows.
    idxOutreachEmailsSentAtStatus: index('idx_outreach_emails_sent_at_status').on(table.sentAt, table.status),
    idxOutreachEmailsDispatchEligibility: index('idx_outreach_emails_dispatch_eligibility')
        .on(table.status, table.nextAttemptAt, table.leaseExpiresAt, table.createdAt)
        .where(sql`${table.status} IN ('queued', 'failed')`),
    outreachEmailsOriginCheck: check(
        'outreach_emails_origin_check',
        sql`${table.origin} IN ('campaign', 'manual', 'agentic', 'unified_inbox')`,
    ),
    outreachEmailsAttemptsCheck: check(
        'outreach_emails_attempts_check',
        sql`${table.attemptCount} >= 0 AND ${table.maxAttempts} >= 1 AND ${table.attemptCount} <= ${table.maxAttempts}`,
    ),
    outreachEmailsRecipientKeyCheck: check(
        'outreach_emails_recipient_key_check',
        sql`length(btrim(${table.toAddress})) > 0 AND length(btrim(${table.idempotencyKey})) > 0`,
    ),
    outreachEmailsOriginShapeCheck: check(
        'outreach_emails_origin_shape_check',
        sql`(
            (${table.origin} = 'campaign' AND ${table.campaignId} IS NOT NULL AND ${table.campaignLeadId} IS NOT NULL AND ${table.sequenceStepId} IS NOT NULL AND ${table.trackingToken} IS NOT NULL)
            OR (${table.origin} = 'agentic' AND ${table.campaignId} IS NOT NULL AND ${table.campaignLeadId} IS NOT NULL AND ${table.sequenceStepId} IS NULL)
            OR (${table.origin} IN ('manual', 'unified_inbox') AND ${table.campaignId} IS NULL AND ${table.campaignLeadId} IS NULL AND ${table.sequenceStepId} IS NULL)
        )`,
    ),
    outreachEmailsCapacityReservationCheck: check(
        'outreach_emails_capacity_reservation_check',
        sql`${table.capacityReleasedAt} IS NULL OR ${table.capacityReservedAt} IS NOT NULL`,
    ),
}))

// Outreach Settings (per-org defaults for campaigns)
export const outreachSettings = pgTable('outreach_settings', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
    // general
    defaultTimezone: text('default_timezone').default('UTC').notNull(),
    defaultSendStartTime: text('default_send_start_time').default('09:00').notNull(),
    defaultSendEndTime: text('default_send_end_time').default('17:00').notNull(),
    sendOnWeekends: boolean('send_on_weekends').default(false).notNull(),
    trackOpens: boolean('track_opens').default(true).notNull(),
    trackClicks: boolean('track_clicks').default(true).notNull(),
    // sending
    defaultDailyLimit: integer('default_daily_limit').default(50).notNull(),
    defaultMinMinutesBetweenEmails: integer('default_min_minutes_between_emails').default(5).notNull(),
    warmupEnabled: boolean('warmup_enabled').default(true).notNull(),
    warmupDays: integer('warmup_days').default(21).notNull(),
    // notifications
    notifyOnReply: boolean('notify_on_reply').default(true).notNull(),
    notifyOnBounce: boolean('notify_on_bounce').default(true).notNull(),
    notifyOnUnsubscribe: boolean('notify_on_unsubscribe').default(false).notNull(),
    weeklyReport: boolean('weekly_report').default(true).notNull(),
    // Automatic circuit breaker (migration 048)
    deliverabilityGuardEnabled: boolean('deliverability_guard_enabled').default(true).notNull(),
    bounceRateLimitPercent: integer('bounce_rate_limit_percent').default(5).notNull(),
    bounceRateMinSample: integer('bounce_rate_min_sample').default(20).notNull(),
    unsubscribeRateLimitPercent: integer('unsubscribe_rate_limit_percent').default(2).notNull(),
    unsubscribeRateMinSample: integer('unsubscribe_rate_min_sample').default(50).notNull(),
    // meta
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

// Outreach Analytics (daily aggregated stats)
export const outreachAnalytics = pgTable('outreach_analytics', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    campaignId: uuid('campaign_id').references(() => campaigns.id),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id),
    date: timestamp('date').notNull(),
    // Stats
    emailsSent: integer('emails_sent').default(0).notNull(),
    emailsDelivered: integer('emails_delivered').default(0).notNull(),
    emailsBounced: integer('emails_bounced').default(0).notNull(),
    opens: integer('opens').default(0).notNull(),
    clicks: integer('clicks').default(0).notNull(),
    replies: integer('replies').default(0).notNull(),
    unsubscribes: integer('unsubscribes').default(0).notNull(),
    leadsAdded: integer('leads_added').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgDateUnique: uniqueIndex('outreach_analytics_org_date_unique').on(table.organizationId, table.date, table.campaignId, table.emailAccountId),
    idxOutreachAnalyticsOrganizationId: index('idx_outreach_analytics_organization_id').on(table.organizationId),
    idxOutreachAnalyticsCampaignId: index('idx_outreach_analytics_campaign_id').on(table.campaignId),
    idxOutreachAnalyticsEmailAccountId: index('idx_outreach_analytics_email_account_id').on(table.emailAccountId),
}))

// Outreach Relations
export const emailAccountsRelations = relations(emailAccounts, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [emailAccounts.organizationId],
        references: [organizations.id],
    }),
    outlookMailbox: one(outlookMailboxes, {
        fields: [emailAccounts.outlookMailboxId],
        references: [outlookMailboxes.id],
    }),
    campaignLeads: many(campaignLeads),
    outreachEmails: many(outreachEmails),
}))

export const leadListsRelations = relations(leadLists, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [leadLists.organizationId],
        references: [organizations.id],
    }),
    leads: many(leads),
}))

export const leadsRelations = relations(leads, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [leads.organizationId],
        references: [organizations.id],
    }),
    leadList: one(leadLists, {
        fields: [leads.leadListId],
        references: [leadLists.id],
    }),
    campaignLeads: many(campaignLeads),
}))

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [campaigns.organizationId],
        references: [organizations.id],
    }),
    sequences: many(sequences),
    campaignLeads: many(campaignLeads),
    outreachEmails: many(outreachEmails),
}))

export const sequencesRelations = relations(sequences, ({ one, many }) => ({
    campaign: one(campaigns, {
        fields: [sequences.campaignId],
        references: [campaigns.id],
    }),
    steps: many(sequenceSteps),
}))

export const sequenceStepsRelations = relations(sequenceSteps, ({ one, many }) => ({
    sequence: one(sequences, {
        fields: [sequenceSteps.sequenceId],
        references: [sequences.id],
    }),
    campaignLeads: many(campaignLeads),
    outreachEmails: many(outreachEmails),
}))

export const campaignLeadsRelations = relations(campaignLeads, ({ one, many }) => ({
    campaign: one(campaigns, {
        fields: [campaignLeads.campaignId],
        references: [campaigns.id],
    }),
    lead: one(leads, {
        fields: [campaignLeads.leadId],
        references: [leads.id],
    }),
    assignedEmailAccount: one(emailAccounts, {
        fields: [campaignLeads.assignedEmailAccountId],
        references: [emailAccounts.id],
    }),
    currentStep: one(sequenceSteps, {
        fields: [campaignLeads.currentStepId],
        references: [sequenceSteps.id],
    }),
    outreachEmails: many(outreachEmails),
}))

export const outreachEmailsRelations = relations(outreachEmails, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachEmails.organizationId],
        references: [organizations.id],
    }),
    campaign: one(campaigns, {
        fields: [outreachEmails.campaignId],
        references: [campaigns.id],
    }),
    campaignLead: one(campaignLeads, {
        fields: [outreachEmails.campaignLeadId],
        references: [campaignLeads.id],
    }),
    sequenceStep: one(sequenceSteps, {
        fields: [outreachEmails.sequenceStepId],
        references: [sequenceSteps.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outreachEmails.emailAccountId],
        references: [emailAccounts.id],
    }),
}))

export const outreachAnalyticsRelations = relations(outreachAnalytics, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachAnalytics.organizationId],
        references: [organizations.id],
    }),
    campaign: one(campaigns, {
        fields: [outreachAnalytics.campaignId],
        references: [campaigns.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outreachAnalytics.emailAccountId],
        references: [emailAccounts.id],
    }),
}))

export const outreachSettingsRelations = relations(outreachSettings, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachSettings.organizationId],
        references: [organizations.id],
    }),
}))

// Zod schemas for outreach module
export const insertEmailAccountSchema = createInsertSchema(emailAccounts)
export const selectEmailAccountSchema = createSelectSchema(emailAccounts)

export const insertLeadListSchema = createInsertSchema(leadLists)
export const selectLeadListSchema = createSelectSchema(leadLists)

export const insertLeadSchema = createInsertSchema(leads)
export const selectLeadSchema = createSelectSchema(leads)

export const insertCampaignSchema = createInsertSchema(campaigns)
export const selectCampaignSchema = createSelectSchema(campaigns)

export const insertSequenceSchema = createInsertSchema(sequences)
export const selectSequenceSchema = createSelectSchema(sequences)

export const insertSequenceStepSchema = createInsertSchema(sequenceSteps)
export const selectSequenceStepSchema = createSelectSchema(sequenceSteps)

export const insertCampaignLeadSchema = createInsertSchema(campaignLeads)
export const selectCampaignLeadSchema = createSelectSchema(campaignLeads)

export const insertOutreachEmailSchema = createInsertSchema(outreachEmails)
export const selectOutreachEmailSchema = createSelectSchema(outreachEmails)

// Outreach Types
export type EmailAccount = typeof emailAccounts.$inferSelect
export type NewEmailAccount = typeof emailAccounts.$inferInsert

export type LeadList = typeof leadLists.$inferSelect
export type NewLeadList = typeof leadLists.$inferInsert

export type Lead = typeof leads.$inferSelect
export type NewLead = typeof leads.$inferInsert

export type Campaign = typeof campaigns.$inferSelect
export type NewCampaign = typeof campaigns.$inferInsert

export type Sequence = typeof sequences.$inferSelect
export type NewSequence = typeof sequences.$inferInsert

export type SequenceStep = typeof sequenceSteps.$inferSelect
export type NewSequenceStep = typeof sequenceSteps.$inferInsert

export type CampaignLead = typeof campaignLeads.$inferSelect
export type NewCampaignLead = typeof campaignLeads.$inferInsert

export type OutreachEmail = typeof outreachEmails.$inferSelect
export type NewOutreachEmail = typeof outreachEmails.$inferInsert

export type OutreachAnalytic = typeof outreachAnalytics.$inferSelect
export type NewOutreachAnalytic = typeof outreachAnalytics.$inferInsert

export type OutreachSettings = typeof outreachSettings.$inferSelect
export type NewOutreachSettings = typeof outreachSettings.$inferInsert

// ============================================
// USER MAIL MODULE (Webmail)
// ============================================

// User Mailboxes (user's email accounts for webmail)
export const mailboxes = pgTable('mailboxes', {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    // SMTP settings
    smtpHost: text('smtp_host').notNull(),
    smtpPort: integer('smtp_port').default(587).notNull(),
    smtpUsername: text('smtp_username').notNull(),
    smtpPasswordEncrypted: text('smtp_password_encrypted').notNull(),
    smtpSecure: boolean('smtp_secure').default(true).notNull(),
    // IMAP settings
    imapHost: text('imap_host').notNull(),
    imapPort: integer('imap_port').default(993).notNull(),
    imapUsername: text('imap_username').notNull(),
    imapPasswordEncrypted: text('imap_password_encrypted').notNull(),
    imapSecure: boolean('imap_secure').default(true).notNull(),
    // SEC-02 — per-mailbox opt-in to skip TLS cert verification (self-signed corporate IMAP)
    skipTlsVerify: boolean('skip_tls_verify').default(false).notNull(),
    // Status
    isDefault: boolean('is_default').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    isNative: boolean('is_native').default(false).notNull(),
    lastSyncAt: timestamp('last_sync_at'),
    syncError: text('sync_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxMailboxesUserId: index('idx_mailboxes_user_id').on(table.userId),
}))

// Mail Folders (INBOX, SENT, DRAFTS, etc.)
export const mailFolders = pgTable('mail_folders', {
    id: uuid('id').primaryKey().defaultRandom(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id).notNull(),
    remoteId: text('remote_id').notNull(),
    name: text('name').notNull(),
    type: text('type').default('custom'), // 'inbox', 'sent', 'drafts', 'trash', 'spam', 'custom'
    unreadCount: integer('unread_count').default(0).notNull(),
    totalCount: integer('total_count').default(0).notNull(),
    uidValidity: integer('uid_validity').default(1).notNull(),
    uidNext: integer('uid_next').default(1).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    mailboxRemoteUnique: uniqueIndex('mail_folder_mailbox_remote_unique').on(table.mailboxId, table.remoteId),
    idxMailFoldersMailboxId: index('idx_mail_folders_mailbox_id').on(table.mailboxId),
}))

// Mail Messages (emails)
export const mailMessages = pgTable('mail_messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id).notNull(),
    folderId: uuid('folder_id').references(() => mailFolders.id).notNull(),
    // RFC 2822
    messageId: text('message_id'),
    inReplyTo: text('in_reply_to'),
    references: text('references'),
    // Headers
    subject: text('subject'),
    fromAddress: text('from_address'),
    fromName: text('from_name'),
    toAddresses: jsonb('to_addresses').default([]),
    ccAddresses: jsonb('cc_addresses').default([]),
    bccAddresses: jsonb('bcc_addresses').default([]),
    // Content
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    headers: jsonb('headers').default({}),
    // Attachments
    attachments: jsonb('attachments').default([]),
    hasAttachments: boolean('has_attachments').default(false).notNull(),
    // Status
    isRead: boolean('is_read').default(false).notNull(),
    isStarred: boolean('is_starred').default(false).notNull(),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    isDraft: boolean('is_draft').default(false).notNull(),
    // Remote
    remoteUid: integer('remote_uid'),
    remoteDate: timestamp('remote_date'),
    size: integer('size').default(0),
    // Timestamps
    receivedAt: timestamp('received_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    folderUidUnique: uniqueIndex('mail_message_folder_uid_unique').on(table.folderId, table.remoteUid),
    idxMailMessagesMailboxId: index('idx_mail_messages_mailbox_id').on(table.mailboxId),
    idxMailMessagesFolderId: index('idx_mail_messages_folder_id').on(table.folderId),
}))

// Email Filters
export const mailFilters = pgTable('mail_filters', {
    id: uuid('id').primaryKey().defaultRandom(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id).notNull(),
    name: text('name').notNull(),
    // Conditions (JSON)
    conditions: jsonb('conditions').notNull(), // { field: 'from'|'to'|'subject'|'body', operator: 'contains'|'equals'|'startsWith'|'regex', value: string }
    // Actions
    actions: jsonb('actions').notNull(), // { action: 'markRead'|'markStarred'|'moveToFolder'|'addLabel'|'markSpam'|'archive', value?: string }
    isActive: boolean('is_active').default(true).notNull(),
    priority: integer('priority').default(0).notNull(), // Higher = runs first
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxMailFiltersMailboxId: index('idx_mail_filters_mailbox_id').on(table.mailboxId),
}))

// Email Signatures
export const signatures = pgTable('signatures', {
    id: uuid('id').primaryKey().defaultRandom(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id).notNull(),
    name: text('name').notNull(),
    content: text('content').notNull(), // HTML content
    isDefault: boolean('is_default').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxSignaturesMailboxId: index('idx_signatures_mailbox_id').on(table.mailboxId),
}))

// Remote-image trust, per user: the sender registrable domains whose images load automatically.
export const userTrustedImageDomains = pgTable('user_trusted_image_domains', {
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    domain: text('domain').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    pk: primaryKey({ columns: [table.userId, table.domain] }),
}))

// Mailbox Relations
export const mailboxesRelations = relations(mailboxes, ({ one, many }) => ({
    user: one(users, {
        fields: [mailboxes.userId],
        references: [users.id],
    }),
    folders: many(mailFolders),
    messages: many(mailMessages),
}))

export const mailFoldersRelations = relations(mailFolders, ({ one, many }) => ({
    mailbox: one(mailboxes, {
        fields: [mailFolders.mailboxId],
        references: [mailboxes.id],
    }),
    messages: many(mailMessages),
}))

export const mailMessagesRelations = relations(mailMessages, ({ one }) => ({
    mailbox: one(mailboxes, {
        fields: [mailMessages.mailboxId],
        references: [mailboxes.id],
    }),
    folder: one(mailFolders, {
        fields: [mailMessages.folderId],
        references: [mailFolders.id],
    }),
}))

export const mailFiltersRelations = relations(mailFilters, ({ one }) => ({
    mailbox: one(mailboxes, {
        fields: [mailFilters.mailboxId],
        references: [mailboxes.id],
    }),
}))

export const signaturesRelations = relations(signatures, ({ one }) => ({
    mailbox: one(mailboxes, {
        fields: [signatures.mailboxId],
        references: [mailboxes.id],
    }),
}))

// Contacts (user's address book for autocomplete)
export const contacts = pgTable('contacts', {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    email: text('email').notNull(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    company: text('company'),
    emailedCount: integer('emailed_count').default(0).notNull(),
    lastEmailedAt: timestamp('last_emailed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    userEmailUnique: uniqueIndex('contact_user_email_unique').on(table.userId, table.email),
    idxContactsUserId: index('idx_contacts_user_id').on(table.userId),
}))

export const contactsRelations = relations(contacts, ({ one }) => ({
    user: one(users, {
        fields: [contacts.userId],
        references: [users.id],
    }),
}))

// Types
export type Contact = typeof contacts.$inferSelect
export type NewContact = typeof contacts.$inferInsert

export type Mailbox = typeof mailboxes.$inferSelect
export type NewMailbox = typeof mailboxes.$inferInsert

export type MailFolder = typeof mailFolders.$inferSelect
export type NewMailFolder = typeof mailFolders.$inferInsert

export type MailMessage = typeof mailMessages.$inferSelect
export type NewMailMessage = typeof mailMessages.$inferInsert

export type MailFilter = typeof mailFilters.$inferSelect
export type NewMailFilter = typeof mailFilters.$inferInsert

export const insertSignatureSchema = createInsertSchema(signatures)
export const selectSignatureSchema = createSelectSchema(signatures)

export type Signature = typeof signatures.$inferSelect
export type NewSignature = typeof signatures.$inferInsert

// User Notifications table
export const userNotifications = pgTable('user_notifications', {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    metadata: jsonb('metadata').default({}),
    read: boolean('read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idxUserNotificationsUserId: index('idx_user_notifications_user_id').on(table.userId),
}))

export const userNotificationsRelations = relations(userNotifications, ({ one }) => ({
    user: one(users, {
        fields: [userNotifications.userId],
        references: [users.id],
    }),
}))

export type UserNotification = typeof userNotifications.$inferSelect
export type NewUserNotification = typeof userNotifications.$inferInsert

// Greylist table — persists MX greylisting state across container restarts.
// In-memory greylisting was reset on every redeploy, so legit MTAs that retry
// after the hold window kept getting a fresh 451 and could never get through.
export const greylist = pgTable('greylist', {
    // key = `${envelopeSender}|${recipient}` (lowercased)
    key: text('key').primaryKey(),
    firstSeen: timestamp('first_seen', { withTimezone: true }).defaultNow().notNull(),
    lastSeen: timestamp('last_seen', { withTimezone: true }).defaultNow().notNull(),
    passed: boolean('passed').default(false).notNull(),
}, (table) => ({
    idxGreylistLastSeen: index('idx_greylist_last_seen').on(table.lastSeen),
}))

export type GreylistEntry = typeof greylist.$inferSelect
export type NewGreylistEntry = typeof greylist.$inferInsert

// ============================================================
// Outreach provider inbound staging (migration 039, Phase 19 PROV-04)
// ============================================================
// TypeScript mirror only — the running schema comes from
// supabase/migrations/039_outreach_provider_events.sql. Composite FKs, CHECK
// constraints, and RLS policies live there; see CLAUDE.md "Schema & Migration Workflow".

/** Attachment metadata retained per event. Binary content is deliberately not stored. */
export interface OutreachProviderAttachment {
    providerId: string | null
    name: string | null
    mimeType: string | null
    size: number | null
    inline: boolean
    contentId: string | null
}

export type OutreachProviderName = 'smtp' | 'outlook' | 'native'

/**
 * Classification is decided exactly once at ingestion, in DSN → auto-reply →
 * human-reply → other order, so the reply and bounce consumers cannot disagree
 * about the same message. 'other' preserves unmatched human mail for Phase 21.
 */
export type OutreachProviderEventClassification = 'reply' | 'bounce' | 'auto_reply' | 'other'

/**
 * Phase 21 (migration 041) materialization lifecycle status. A worker leases a
 * `pending` (or stale `processing`) event, commits the normalized conversation
 * message, then flips it to `materialized`; exhausted retries land on `failed`.
 * Deliberately independent from `processed_at` (classification side effects).
 */
export type OutreachProviderEventMaterializationStatus = 'pending' | 'processing' | 'materialized' | 'failed' | 'skipped'

/**
 * Bounded, resumable per-account ingestion state. Replaces user-visible read/unread
 * flags as the processing cursor — those are a human's state and mutable from any
 * mail client.
 */
export const outreachProviderCursors = pgTable('outreach_provider_cursors', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    provider: text('provider').$type<OutreachProviderName>().notNull(),
    /** Outlook: opaque Graph @odata.deltaLink, replayed and never parsed. */
    deltaCursor: text('delta_cursor'),
    /** IMAP: UIDVALIDITY guards lastUid; a change means UIDs were renumbered. */
    uidValidity: bigint('uid_validity', { mode: 'number' }),
    lastUid: bigint('last_uid', { mode: 'number' }),
    /** Native: receivedAt plus an id tie breaker, since timestamps collide. */
    lastReceivedAt: timestamp('last_received_at'),
    lastProviderMessageId: text('last_provider_message_id'),
    leaseToken: uuid('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    lastSuccessAt: timestamp('last_success_at'),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at'),
    retryAt: timestamp('retry_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    accountProviderUnique: uniqueIndex('outreach_provider_cursors_account_provider_unique')
        .on(table.organizationId, table.emailAccountId, table.provider),
    idxDue: index('idx_outreach_provider_cursors_due').on(table.retryAt),
    providerCheck: check(
        'outreach_provider_cursors_provider_check',
        sql`${table.provider} IN ('smtp', 'outlook', 'native')`,
    ),
    uidStateCheck: check(
        'outreach_provider_cursors_uid_state_check',
        sql`${table.lastUid} IS NULL OR ${table.uidValidity} IS NOT NULL`,
    ),
    leaseCheck: check(
        'outreach_provider_cursors_lease_check',
        sql`(${table.leaseToken} IS NULL) = (${table.leaseExpiresAt} IS NULL)`,
    ),
}))

/**
 * One durable row per inbound provider item, deduplicated on
 * (organizationId, emailAccountId, provider, providerMessageId) BEFORE any side
 * effect. Phase 21 materializes conversation messages from these rows instead of
 * re-polling providers, which is why full bodies are retained.
 */
export const outreachProviderEvents = pgTable('outreach_provider_events', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    provider: text('provider').$type<OutreachProviderName>().notNull(),
    /** native mail_messages.id, IMAP `uidvalidity:uid`, or Graph message id. */
    providerMessageId: text('provider_message_id').notNull(),
    messageId: text('message_id'),
    inReplyTo: text('in_reply_to'),
    messageReferences: text('message_references'),
    classification: text('classification').$type<OutreachProviderEventClassification>().notNull(),
    fromAddress: text('from_address'),
    toAddresses: jsonb('to_addresses').$type<string[]>().default([]).notNull(),
    ccAddresses: jsonb('cc_addresses').$type<string[]>().default([]).notNull(),
    subject: text('subject'),
    textBody: text('text_body'),
    htmlBody: text('html_body'),
    headers: jsonb('headers').$type<Record<string, string>>().default({}).notNull(),
    attachments: jsonb('attachments').$type<OutreachProviderAttachment[]>().default([]).notNull(),
    receivedAt: timestamp('received_at').notNull(),
    // Phase 19 classification/domain-side-effect processing. INDEPENDENT from the
    // Phase 21 materialization lifecycle below — neither may be reused as the other's claim.
    processedAt: timestamp('processed_at'),
    processingError: text('processing_error'),
    // ---- Phase 21 (migration 041) materialization lifecycle ----
    // Whether this staged event has been turned into a normalized conversation message.
    materializationStatus: text('materialization_status')
        .$type<OutreachProviderEventMaterializationStatus>().default('pending').notNull(),
    materializationLeaseToken: uuid('materialization_lease_token'),
    materializationLeaseExpiresAt: timestamp('materialization_lease_expires_at'),
    materializationAttempts: integer('materialization_attempts').default(0).notNull(),
    materializationError: text('materialization_error'),
    materializedAt: timestamp('materialized_at'),
    // Composite (id, organization_id) FK lives in SQL; declared here for type-awareness only.
    conversationMessageId: uuid('conversation_message_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    providerMessageUnique: uniqueIndex('outreach_provider_events_provider_message_unique')
        .on(table.organizationId, table.emailAccountId, table.provider, table.providerMessageId),
    idxPending: index('idx_outreach_provider_events_pending').on(table.classification, table.receivedAt),
    idxOrgReceived: index('idx_outreach_provider_events_org_received').on(table.organizationId, table.receivedAt),
    idxAccountReceived: index('idx_outreach_provider_events_account_received').on(table.emailAccountId, table.receivedAt),
    idxMessageId: index('idx_outreach_provider_events_message_id').on(table.organizationId, table.messageId),
    // Materialization claim queue and the one-event-to-one-message link (both partial in SQL).
    idxMaterializationClaim: index('idx_outreach_provider_events_materialization_claim')
        .on(table.materializationStatus, table.receivedAt),
    materializedMessageUnique: uniqueIndex('outreach_provider_events_materialized_message_unique')
        .on(table.conversationMessageId),
    providerCheck: check(
        'outreach_provider_events_provider_check',
        sql`${table.provider} IN ('smtp', 'outlook', 'native')`,
    ),
    classificationCheck: check(
        'outreach_provider_events_classification_check',
        sql`${table.classification} IN ('reply', 'bounce', 'auto_reply', 'other')`,
    ),
    providerMessageIdCheck: check(
        'outreach_provider_events_provider_message_id_check',
        sql`length(btrim(${table.providerMessageId})) > 0`,
    ),
    materializationStatusCheck: check(
        'outreach_provider_events_materialization_status_check',
        sql`${table.materializationStatus} IN ('pending', 'processing', 'materialized', 'failed', 'skipped')`,
    ),
    materializationLeaseCheck: check(
        'outreach_provider_events_materialization_lease_check',
        sql`(${table.materializationLeaseToken} IS NULL) = (${table.materializationLeaseExpiresAt} IS NULL)`,
    ),
    materializationAttemptsCheck: check(
        'outreach_provider_events_materialization_attempts_check',
        sql`${table.materializationAttempts} >= 0`,
    ),
    materializedRequiresMessage: check(
        'outreach_provider_events_materialized_requires_message',
        sql`${table.materializationStatus} <> 'materialized' OR (${table.materializedAt} IS NOT NULL AND ${table.conversationMessageId} IS NOT NULL)`,
    ),
}))

export const outreachProviderCursorsRelations = relations(outreachProviderCursors, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachProviderCursors.organizationId],
        references: [organizations.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outreachProviderCursors.emailAccountId],
        references: [emailAccounts.id],
    }),
}))

export const outreachProviderEventsRelations = relations(outreachProviderEvents, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachProviderEvents.organizationId],
        references: [organizations.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outreachProviderEvents.emailAccountId],
        references: [emailAccounts.id],
    }),
}))

export type OutreachProviderCursor = typeof outreachProviderCursors.$inferSelect
export type NewOutreachProviderCursor = typeof outreachProviderCursors.$inferInsert
export type OutreachProviderEvent = typeof outreachProviderEvents.$inferSelect
export type NewOutreachProviderEvent = typeof outreachProviderEvents.$inferInsert

// ============================================================
// Unified Inbox foundation (migration 041, Phase 21 UIF-01)
// ============================================================
// TypeScript mirror only — the running schema comes from
// supabase/migrations/041_unified_inbox_foundation.sql. Composite (id, organization_id)
// foreign keys, CHECK constraints, partial indexes, and defense-in-depth RLS live there;
// see CLAUDE.md "Schema & Migration Workflow". A Drizzle declaration never applies a
// database constraint — the .references() calls below are single-column for
// type-awareness while the SQL enforces the composite tenant bindings.

export type OutreachConversationStatus = 'open' | 'closed'
export type OutreachMessageDirection = 'inbound' | 'outbound'
export type OutreachConversationParticipantRole = 'from' | 'to' | 'cc' | 'bcc' | 'reply_to'
export type OutreachMessageMatchStrategy =
    | 'in_reply_to'
    | 'references'
    | 'provider_thread'
    | 'address_heuristic'
    | 'outbound'
    | 'none'

/** A normalized address token stored in the message address jsonb arrays. */
export interface OutreachConversationAddress {
    address: string
    name: string | null
}

/**
 * Organization-owned thread summary and attribution. `threadKey` is the tenant-unique
 * thread identity from the normalizer; `lastMessageId` is denormalized for the list view
 * and its composite FK is added at the end of migration 041 to break the creation cycle.
 */
export const outreachConversations = pgTable('outreach_conversations', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    leadId: uuid('lead_id').references(() => leads.id),
    campaignId: uuid('campaign_id').references(() => campaigns.id),
    campaignLeadId: uuid('campaign_lead_id').references(() => campaignLeads.id),
    providerThreadId: text('provider_thread_id'),
    threadKey: text('thread_key').notNull(),
    normalizedSubject: text('normalized_subject'),
    status: text('status').$type<OutreachConversationStatus>().default('open').notNull(),
    lastMessageId: uuid('last_message_id'),
    lastMessageAt: timestamp('last_message_at'),
    lastInboundAt: timestamp('last_inbound_at'),
    lastOutboundAt: timestamp('last_outbound_at'),
    latestMessagePreview: text('latest_message_preview'),
    // Phase 22 (UIX-04): archive is ORTHOGONAL to open/closed status. archivedAt NULL = active.
    archivedAt: timestamp('archived_at'),
    archivedByUserId: uuid('archived_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    threadKeyUnique: uniqueIndex('outreach_conversations_thread_key_unique')
        .on(table.organizationId, table.emailAccountId, table.threadKey),
    idxList: index('idx_outreach_conversations_list').on(table.organizationId, table.lastMessageAt, table.id),
    idxAccount: index('idx_outreach_conversations_account').on(table.organizationId, table.emailAccountId, table.lastMessageAt),
    idxStatus: index('idx_outreach_conversations_status').on(table.organizationId, table.status, table.lastMessageAt),
    idxUnread: index('idx_outreach_conversations_unread').on(table.organizationId, table.lastInboundAt),
    idxLead: index('idx_outreach_conversations_lead').on(table.organizationId, table.leadId),
    idxCampaign: index('idx_outreach_conversations_campaign').on(table.organizationId, table.campaignId),
    idxArchived: index('idx_outreach_conversations_archived').on(table.organizationId, table.archivedAt),
    statusCheck: check(
        'outreach_conversations_status_check',
        sql`${table.status} IN ('open', 'closed')`,
    ),
    threadKeyCheck: check(
        'outreach_conversations_thread_key_check',
        sql`length(btrim(${table.threadKey})) > 0`,
    ),
    campaignLeadRequiresCampaign: check(
        'outreach_conversations_campaign_lead_requires_campaign',
        sql`${table.campaignLeadId} IS NULL OR ${table.campaignId} IS NOT NULL`,
    ),
}))

/**
 * Immutable normalized message record. `sourceKey` is the per-account dedupe identity
 * (never the RFC Message-ID); provider replay resolves to the same key. RFC threading
 * fields are indexed but intentionally not unique.
 */
export const outreachConversationMessages = pgTable('outreach_conversation_messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    outreachEmailId: uuid('outreach_email_id').references(() => outreachEmails.id),
    direction: text('direction').$type<OutreachMessageDirection>().notNull(),
    provider: text('provider').$type<OutreachProviderName>().notNull(),
    providerMessageId: text('provider_message_id'),
    providerThreadId: text('provider_thread_id'),
    sourceKey: text('source_key').notNull(),
    internetMessageId: text('internet_message_id'),
    inReplyTo: text('in_reply_to'),
    messageReferences: text('message_references'),
    subject: text('subject'),
    fromAddress: text('from_address'),
    fromName: text('from_name'),
    toAddresses: jsonb('to_addresses').$type<OutreachConversationAddress[]>().default([]).notNull(),
    ccAddresses: jsonb('cc_addresses').$type<OutreachConversationAddress[]>().default([]).notNull(),
    bccAddresses: jsonb('bcc_addresses').$type<OutreachConversationAddress[]>().default([]).notNull(),
    replyToAddresses: jsonb('reply_to_addresses').$type<OutreachConversationAddress[]>().default([]).notNull(),
    plainBody: text('plain_body'),
    htmlBody: text('html_body'),
    headers: jsonb('headers').$type<Record<string, string>>().default({}).notNull(),
    attachments: jsonb('attachments').$type<OutreachProviderAttachment[]>().default([]).notNull(),
    hasAttachments: boolean('has_attachments').default(false).notNull(),
    classification: text('classification').$type<OutreachProviderEventClassification>().default('other').notNull(),
    matchStrategy: text('match_strategy').$type<OutreachMessageMatchStrategy>(),
    matchConfidence: text('match_confidence'),
    sentAt: timestamp('sent_at'),
    receivedAt: timestamp('received_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    sourceKeyUnique: uniqueIndex('outreach_conversation_messages_source_key_unique')
        .on(table.organizationId, table.emailAccountId, table.sourceKey),
    // SQL (041) indexes on COALESCE(received_at, sent_at, created_at) for thread order;
    // this Drizzle mirror lists the plain columns since 0.30.4 index().on() takes columns only.
    idxThread: index('idx_outreach_conversation_messages_thread')
        .on(table.organizationId, table.conversationId, table.receivedAt, table.id),
    idxInternetMessageId: index('idx_outreach_conversation_messages_internet_message_id')
        .on(table.organizationId, table.internetMessageId),
    idxInReplyTo: index('idx_outreach_conversation_messages_in_reply_to')
        .on(table.organizationId, table.inReplyTo),
    idxOutreachEmail: index('idx_outreach_conversation_messages_outreach_email')
        .on(table.organizationId, table.outreachEmailId),
    directionCheck: check(
        'outreach_conversation_messages_direction_check',
        sql`${table.direction} IN ('inbound', 'outbound')`,
    ),
    providerCheck: check(
        'outreach_conversation_messages_provider_check',
        sql`${table.provider} IN ('smtp', 'outlook', 'native')`,
    ),
    classificationCheck: check(
        'outreach_conversation_messages_classification_check',
        sql`${table.classification} IN ('reply', 'bounce', 'auto_reply', 'other')`,
    ),
    sourceKeyCheck: check(
        'outreach_conversation_messages_source_key_check',
        sql`length(btrim(${table.sourceKey})) > 0`,
    ),
    matchStrategyCheck: check(
        'outreach_conversation_messages_match_strategy_check',
        sql`${table.matchStrategy} IS NULL OR ${table.matchStrategy} IN ('in_reply_to', 'references', 'provider_thread', 'address_heuristic', 'outbound', 'none')`,
    ),
}))

/** Normalized address/role rows per conversation; unique within org/conversation/address/role. */
export const outreachConversationParticipants = pgTable('outreach_conversation_participants', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    address: text('address').notNull(),
    name: text('name'),
    role: text('role').$type<OutreachConversationParticipantRole>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    participantUnique: uniqueIndex('outreach_conversation_participants_unique')
        .on(table.organizationId, table.conversationId, table.address, table.role),
    idxAddress: index('idx_outreach_conversation_participants_address')
        .on(table.organizationId, table.address),
    roleCheck: check(
        'outreach_conversation_participants_role_check',
        sql`${table.role} IN ('from', 'to', 'cc', 'bcc', 'reply_to')`,
    ),
    addressCheck: check(
        'outreach_conversation_participants_address_check',
        sql`length(btrim(${table.address})) > 0`,
    ),
}))

/**
 * Per-user last-read state. Absence of a row means unread whenever the conversation has an
 * incoming message; unique within org/conversation/user.
 */
export const outreachConversationReads = pgTable('outreach_conversation_reads', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    lastReadMessageId: uuid('last_read_message_id'),
    lastReadAt: timestamp('last_read_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    readUnique: uniqueIndex('outreach_conversation_reads_unique')
        .on(table.organizationId, table.conversationId, table.userId),
    idxUser: index('idx_outreach_conversation_reads_user')
        .on(table.organizationId, table.userId),
}))

export const outreachConversationsRelations = relations(outreachConversations, ({ one, many }) => ({
    organization: one(organizations, {
        fields: [outreachConversations.organizationId],
        references: [organizations.id],
    }),
    emailAccount: one(emailAccounts, {
        fields: [outreachConversations.emailAccountId],
        references: [emailAccounts.id],
    }),
    lead: one(leads, {
        fields: [outreachConversations.leadId],
        references: [leads.id],
    }),
    campaign: one(campaigns, {
        fields: [outreachConversations.campaignId],
        references: [campaigns.id],
    }),
    messages: many(outreachConversationMessages),
    participants: many(outreachConversationParticipants),
    reads: many(outreachConversationReads),
}))

export const outreachConversationMessagesRelations = relations(outreachConversationMessages, ({ one }) => ({
    organization: one(organizations, {
        fields: [outreachConversationMessages.organizationId],
        references: [organizations.id],
    }),
    conversation: one(outreachConversations, {
        fields: [outreachConversationMessages.conversationId],
        references: [outreachConversations.id],
    }),
    outreachEmail: one(outreachEmails, {
        fields: [outreachConversationMessages.outreachEmailId],
        references: [outreachEmails.id],
    }),
}))

export const outreachConversationParticipantsRelations = relations(outreachConversationParticipants, ({ one }) => ({
    conversation: one(outreachConversations, {
        fields: [outreachConversationParticipants.conversationId],
        references: [outreachConversations.id],
    }),
}))

export const outreachConversationReadsRelations = relations(outreachConversationReads, ({ one }) => ({
    conversation: one(outreachConversations, {
        fields: [outreachConversationReads.conversationId],
        references: [outreachConversations.id],
    }),
    user: one(users, {
        fields: [outreachConversationReads.userId],
        references: [users.id],
    }),
}))

export type OutreachConversation = typeof outreachConversations.$inferSelect
export type NewOutreachConversation = typeof outreachConversations.$inferInsert
export type OutreachConversationMessage = typeof outreachConversationMessages.$inferSelect
export type NewOutreachConversationMessage = typeof outreachConversationMessages.$inferInsert
export type OutreachConversationParticipant = typeof outreachConversationParticipants.$inferSelect
export type NewOutreachConversationParticipant = typeof outreachConversationParticipants.$inferInsert
export type OutreachConversationRead = typeof outreachConversationReads.$inferSelect
export type NewOutreachConversationRead = typeof outreachConversationReads.$inferInsert

// ============================================================
// Unified Inbox operator workflows (Phase 22 UIX-04 / UIX-05) — migration 042
// ============================================================
// Every operator action (label, archive, reminder, snippet, scheduled reply) is a durable,
// organization-scoped row — never browser state. Tables mirror 042 byte-for-byte on names.

/**
 * Private object-storage bucket for inbox attachments.
 *
 * Cloudflare R2 bucket `xmail-inbox-attachments` (WEUR, private) as of migration 057;
 * previously the Supabase bucket `inbox-attachments` from migration 042. Only NEW uploads
 * use this constant — download/delete read `inbox_attachments.storage_bucket` off the row,
 * so any pre-existing object keeps resolving to the bucket it was actually written to.
 */
export const INBOX_ATTACHMENTS_BUCKET = 'xmail-inbox-attachments'

export type InboxSendCommandMode = 'reply' | 'reply_all' | 'forward'
export type InboxSendCommandStatus =
    | 'draft'
    | 'scheduled'
    | 'queued'
    | 'sending'
    | 'sent'
    | 'failed'
    | 'cancelled'
    | 'held'
export type InboxReminderStatus = 'scheduled' | 'notified' | 'cancelled' | 'done'
export type InboxAttachmentStatus = 'pending' | 'ready' | 'failed' | 'deleted'

/** A recipient snapshot frozen into a send command. */
export interface InboxRecipient {
    address: string
    name?: string | null
}

/** Organization-owned label. Name is unique case-insensitively within an organization. */
export const inboxLabels = pgTable('inbox_labels', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    name: text('name').notNull(),
    color: text('color'),
    createdByUserId: uuid('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    // SQL (042) uses a case-insensitive unique index on (organization_id, lower(name)); the
    // Drizzle 0.30.4 mirror lists plain columns since uniqueIndex().on() takes columns only.
    nameCiUnique: uniqueIndex('inbox_labels_org_name_ci_unique').on(table.organizationId, table.name),
    nameCheck: check('inbox_labels_name_check', sql`length(btrim(${table.name})) > 0 AND length(${table.name}) <= 80`),
}))

/** Conversation <-> label join. Deleting a label removes only the join, never the conversation. */
export const inboxConversationLabels = pgTable('inbox_conversation_labels', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    labelId: uuid('label_id').references(() => inboxLabels.id).notNull(),
    createdByUserId: uuid('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    joinUnique: uniqueIndex('inbox_conversation_labels_unique').on(table.organizationId, table.conversationId, table.labelId),
    idxLabel: index('idx_inbox_conversation_labels_label').on(table.organizationId, table.labelId),
}))

/** Per-conversation, per-user due reminder. Absence of a due row means nothing is pending. */
export const inboxReminders = pgTable('inbox_reminders', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    remindAt: timestamp('remind_at').notNull(),
    note: text('note'),
    status: text('status').$type<InboxReminderStatus>().default('scheduled').notNull(),
    notifiedAt: timestamp('notified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxDue: index('idx_inbox_reminders_due').on(table.remindAt),
    idxConversation: index('idx_inbox_reminders_conversation').on(table.organizationId, table.conversationId),
    idxUser: index('idx_inbox_reminders_user').on(table.organizationId, table.userId, table.status),
    statusCheck: check('inbox_reminders_status_check', sql`${table.status} IN ('scheduled', 'notified', 'cancelled', 'done')`),
}))

/** Organization-owned reusable reply snippet/macro. Name unique case-insensitively per org. */
export const inboxSnippets = pgTable('inbox_snippets', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    createdByUserId: uuid('created_by_user_id'),
    name: text('name').notNull(),
    body: text('body').notNull(),
    shortcut: text('shortcut'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    nameCiUnique: uniqueIndex('inbox_snippets_org_name_ci_unique').on(table.organizationId, table.name),
    idxOrg: index('idx_inbox_snippets_org').on(table.organizationId, table.name),
    nameCheck: check('inbox_snippets_name_check', sql`length(btrim(${table.name})) > 0 AND length(${table.name}) <= 120`),
}))

/**
 * Durable, restart-safe reply/forward send command. Recipients/headers are SNAPSHOTTED at
 * creation, dispatch is leased + idempotent, and the resulting message/email are linked back.
 */
export const inboxSendCommands = pgTable('inbox_send_commands', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id).notNull(),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id).notNull(),
    sourceMessageId: uuid('source_message_id'),
    mode: text('mode').$type<InboxSendCommandMode>().notNull(),
    toRecipients: jsonb('to_recipients').$type<InboxRecipient[]>().default([]).notNull(),
    ccRecipients: jsonb('cc_recipients').$type<InboxRecipient[]>().default([]).notNull(),
    bccRecipients: jsonb('bcc_recipients').$type<InboxRecipient[]>().default([]).notNull(),
    subject: text('subject'),
    bodyText: text('body_text'),
    bodyHtml: text('body_html'),
    inReplyTo: text('in_reply_to'),
    messageReferences: text('message_references'),
    attachmentIds: jsonb('attachment_ids').$type<string[]>().default([]).notNull(),
    status: text('status').$type<InboxSendCommandStatus>().default('scheduled').notNull(),
    scheduledAt: timestamp('scheduled_at'),
    dueAt: timestamp('due_at').defaultNow().notNull(),
    leaseToken: uuid('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(8).notNull(),
    lastError: text('last_error'),
    lastPolicyCode: text('last_policy_code'),
    idempotencyKey: text('idempotency_key').notNull(),
    resultingConversationMessageId: uuid('resulting_conversation_message_id'),
    resultingOutreachEmailId: uuid('resulting_outreach_email_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgIdempotencyUnique: uniqueIndex('inbox_send_commands_org_idempotency_unique').on(table.organizationId, table.idempotencyKey),
    idxDue: index('idx_inbox_send_commands_due').on(table.dueAt),
    idxConversation: index('idx_inbox_send_commands_conversation').on(table.organizationId, table.conversationId, table.status),
    modeCheck: check('inbox_send_commands_mode_check', sql`${table.mode} IN ('reply', 'reply_all', 'forward')`),
    statusCheck: check(
        'inbox_send_commands_status_check',
        sql`${table.status} IN ('draft', 'scheduled', 'queued', 'sending', 'sent', 'failed', 'cancelled', 'held')`,
    ),
    leaseCheck: check('inbox_send_commands_lease_check', sql`(${table.leaseToken} IS NULL) = (${table.leaseExpiresAt} IS NULL)`),
    attemptsCheck: check('inbox_send_commands_attempts_check', sql`${table.attempts} >= 0 AND ${table.maxAttempts} >= 1 AND ${table.attempts} <= ${table.maxAttempts}`),
}))

/** Attachment metadata + a private Storage object reference. NO binary bytes in Postgres. */
export const inboxAttachments = pgTable('inbox_attachments', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    sendCommandId: uuid('send_command_id'),
    createdByUserId: uuid('created_by_user_id'),
    storageBucket: text('storage_bucket').default(INBOX_ATTACHMENTS_BUCKET).notNull(),
    storagePath: text('storage_path').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).default(0).notNull(),
    checksum: text('checksum'),
    status: text('status').$type<InboxAttachmentStatus>().default('pending').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    objectUnique: uniqueIndex('inbox_attachments_object_unique').on(table.storageBucket, table.storagePath),
    idxCommand: index('idx_inbox_attachments_command').on(table.organizationId, table.sendCommandId),
    idxStatus: index('idx_inbox_attachments_status').on(table.status, table.createdAt),
    statusCheck: check('inbox_attachments_status_check', sql`${table.status} IN ('pending', 'ready', 'failed', 'deleted')`),
    sizeCheck: check('inbox_attachments_size_check', sql`${table.sizeBytes} >= 0 AND ${table.sizeBytes} <= 26214400`),
}))

export const inboxLabelsRelations = relations(inboxLabels, ({ one, many }) => ({
    organization: one(organizations, { fields: [inboxLabels.organizationId], references: [organizations.id] }),
    conversationLabels: many(inboxConversationLabels),
}))

export const inboxConversationLabelsRelations = relations(inboxConversationLabels, ({ one }) => ({
    conversation: one(outreachConversations, { fields: [inboxConversationLabels.conversationId], references: [outreachConversations.id] }),
    label: one(inboxLabels, { fields: [inboxConversationLabels.labelId], references: [inboxLabels.id] }),
}))

export const inboxRemindersRelations = relations(inboxReminders, ({ one }) => ({
    conversation: one(outreachConversations, { fields: [inboxReminders.conversationId], references: [outreachConversations.id] }),
    user: one(users, { fields: [inboxReminders.userId], references: [users.id] }),
}))

export const inboxSendCommandsRelations = relations(inboxSendCommands, ({ one, many }) => ({
    organization: one(organizations, { fields: [inboxSendCommands.organizationId], references: [organizations.id] }),
    conversation: one(outreachConversations, { fields: [inboxSendCommands.conversationId], references: [outreachConversations.id] }),
    actor: one(users, { fields: [inboxSendCommands.actorUserId], references: [users.id] }),
    emailAccount: one(emailAccounts, { fields: [inboxSendCommands.emailAccountId], references: [emailAccounts.id] }),
    attachments: many(inboxAttachments),
}))

export const inboxAttachmentsRelations = relations(inboxAttachments, ({ one }) => ({
    organization: one(organizations, { fields: [inboxAttachments.organizationId], references: [organizations.id] }),
    sendCommand: one(inboxSendCommands, { fields: [inboxAttachments.sendCommandId], references: [inboxSendCommands.id] }),
}))

export type InboxLabel = typeof inboxLabels.$inferSelect
export type NewInboxLabel = typeof inboxLabels.$inferInsert
export type InboxConversationLabel = typeof inboxConversationLabels.$inferSelect
export type NewInboxConversationLabel = typeof inboxConversationLabels.$inferInsert
export type InboxReminder = typeof inboxReminders.$inferSelect
export type NewInboxReminder = typeof inboxReminders.$inferInsert
export type InboxSnippet = typeof inboxSnippets.$inferSelect
export type NewInboxSnippet = typeof inboxSnippets.$inferInsert
export type InboxSendCommand = typeof inboxSendCommands.$inferSelect
export type NewInboxSendCommand = typeof inboxSendCommands.$inferInsert
export type InboxAttachment = typeof inboxAttachments.$inferSelect
export type NewInboxAttachment = typeof inboxAttachments.$inferInsert

// ============================================================
// AI inbox automation + audit (Phase 23 AI-01 / AI-03 / AI-05) — migration 043
// ============================================================
// Two SEPARATE default-off controls plus an append-only AI-run audit. Tables mirror 043
// byte-for-byte on names. EFFECTIVE autonomy is the INTERSECTION of the org and campaign flags
// with the kill switch and the Phase 18 delivery policy — never a single stored "on" bit.

export type OutreachAiRunKind = 'draft' | 'autonomous'
export type OutreachAiRunStatus =
    | 'pending'
    | 'running'
    | 'awaiting_approval'
    | 'completed'
    | 'failed'
    | 'deferred'
    | 'cancelled'
export type OutreachAiRunAction = 'draft' | 'wait' | 'complete' | 'escalate' | 'none'

/**
 * Per-organization AI controls. draftAssistanceEnabled and autonomousEnabled are SEPARATE
 * permissions, BOTH default OFF. autonomyPausedAt is the immediate org kill switch. This row alone
 * never authorizes an autonomous send — the campaign flag + policy gate complete the intersection.
 */
export const outreachAiSettings = pgTable('outreach_ai_settings', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
    draftAssistanceEnabled: boolean('draft_assistance_enabled').default(false).notNull(),
    autonomousEnabled: boolean('autonomous_enabled').default(false).notNull(),
    autonomyPausedAt: timestamp('autonomy_paused_at'),
    autonomyPausedReason: text('autonomy_paused_reason'),
    modelProfile: text('model_profile'),
    maxAutonomousFollowUps: integer('max_autonomous_follow_ups').default(2).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    maxFollowUpsCheck: check('outreach_ai_settings_max_follow_ups_check', sql`${table.maxAutonomousFollowUps} >= 0 AND ${table.maxAutonomousFollowUps} <= 100`),
    pauseReasonRequiresPause: check('outreach_ai_settings_pause_reason_requires_pause', sql`${table.autonomyPausedReason} IS NULL OR ${table.autonomyPausedAt} IS NOT NULL`),
}))

/**
 * Append-only AI-run audit. Stores stable input message REFERENCES + a deterministic context hash,
 * the prompt version / provider / model / allowlisted parameters, the sanitized draft, the policy
 * result, actor/approval, and the durable send-command / outreach-email links. It NEVER stores API
 * keys, Authorization headers, or the system prompt / hidden reasoning (locked decision #5).
 */
export const outreachAiRuns = pgTable('outreach_ai_runs', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    conversationId: uuid('conversation_id'),
    campaignId: uuid('campaign_id'),
    campaignLeadId: uuid('campaign_lead_id'),
    triggerMessageId: uuid('trigger_message_id'),
    inputMessageIds: jsonb('input_message_ids').$type<string[]>().default([]).notNull(),
    contextHash: text('context_hash'),
    runKind: text('run_kind').$type<OutreachAiRunKind>().notNull(),
    status: text('status').$type<OutreachAiRunStatus>().default('pending').notNull(),
    action: text('action').$type<OutreachAiRunAction>(),
    promptVersion: text('prompt_version'),
    provider: text('provider'),
    model: text('model'),
    modelParameters: jsonb('model_parameters').$type<Record<string, unknown>>().default({}).notNull(),
    outputSubject: text('output_subject'),
    outputBody: text('output_body'),
    outputOutcome: text('output_outcome'),
    policyCode: text('policy_code'),
    policyRetryAt: timestamp('policy_retry_at'),
    actorUserId: uuid('actor_user_id'),
    approvedByUserId: uuid('approved_by_user_id'),
    approvedAt: timestamp('approved_at'),
    sendCommandId: uuid('send_command_id'),
    outreachEmailId: uuid('outreach_email_id'),
    leaseToken: uuid('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(5).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    latencyMs: integer('latency_ms'),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    totalTokens: integer('total_tokens'),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgIdempotencyUnique: uniqueIndex('outreach_ai_runs_org_idempotency_unique').on(table.organizationId, table.idempotencyKey),
    idxClaim: index('idx_outreach_ai_runs_claim').on(table.createdAt),
    idxLease: index('idx_outreach_ai_runs_lease').on(table.leaseExpiresAt),
    idxOrgCreated: index('idx_outreach_ai_runs_org_created').on(table.organizationId, table.createdAt),
    idxConversation: index('idx_outreach_ai_runs_conversation').on(table.organizationId, table.conversationId, table.createdAt),
    idxCampaign: index('idx_outreach_ai_runs_campaign').on(table.organizationId, table.campaignId, table.createdAt),
    idxSendCommand: index('idx_outreach_ai_runs_send_command').on(table.organizationId, table.sendCommandId),
    kindCheck: check('outreach_ai_runs_kind_check', sql`${table.runKind} IN ('draft', 'autonomous')`),
    statusCheck: check('outreach_ai_runs_status_check', sql`${table.status} IN ('pending', 'running', 'awaiting_approval', 'completed', 'failed', 'deferred', 'cancelled')`),
    actionCheck: check('outreach_ai_runs_action_check', sql`${table.action} IS NULL OR ${table.action} IN ('draft', 'wait', 'complete', 'escalate', 'none')`),
    leaseCheck: check('outreach_ai_runs_lease_check', sql`(${table.leaseToken} IS NULL) = (${table.leaseExpiresAt} IS NULL)`),
    attemptsCheck: check('outreach_ai_runs_attempts_check', sql`${table.attempts} >= 0 AND ${table.maxAttempts} >= 1 AND ${table.attempts} <= ${table.maxAttempts}`),
    idempotencyKeyCheck: check('outreach_ai_runs_idempotency_key_check', sql`length(btrim(${table.idempotencyKey})) > 0`),
    approvalCheck: check('outreach_ai_runs_approval_check', sql`(${table.approvedByUserId} IS NULL) = (${table.approvedAt} IS NULL)`),
}))

export const outreachAiSettingsRelations = relations(outreachAiSettings, ({ one }) => ({
    organization: one(organizations, { fields: [outreachAiSettings.organizationId], references: [organizations.id] }),
}))

export const outreachAiRunsRelations = relations(outreachAiRuns, ({ one }) => ({
    organization: one(organizations, { fields: [outreachAiRuns.organizationId], references: [organizations.id] }),
    conversation: one(outreachConversations, { fields: [outreachAiRuns.conversationId], references: [outreachConversations.id] }),
    campaign: one(campaigns, { fields: [outreachAiRuns.campaignId], references: [campaigns.id] }),
    actor: one(users, { fields: [outreachAiRuns.actorUserId], references: [users.id] }),
    sendCommand: one(inboxSendCommands, { fields: [outreachAiRuns.sendCommandId], references: [inboxSendCommands.id] }),
}))

export type OutreachAiSettings = typeof outreachAiSettings.$inferSelect
export type NewOutreachAiSettings = typeof outreachAiSettings.$inferInsert
export type OutreachAiRun = typeof outreachAiRuns.$inferSelect
export type NewOutreachAiRun = typeof outreachAiRuns.$inferInsert

// ============================================================
// Agent gateway + durable outreach events (Phase 25/26) — migration 045
// ============================================================

export const OUTREACH_AGENT_SCOPES = [
    'outreach:read',
    'prospects:search',
    'prospects:enrich',
    'prospects:assess',
    'prospects:write',
    'campaigns:draft',
    'campaigns:request_activation',
    'campaigns:pause',
    // Read-modify-revert the email copy of existing campaigns (migration 072). Cannot send or activate.
    'campaigns:copy',
    // Day-to-day operation of existing outreach (migration 073): campaign settings, leads, inbox limits,
    // suppressions, plus read-only inbox and analytics. Cannot send, activate or touch credentials.
    'outreach:manage',
    'approvals:read',
    'events:read',
] as const

export type OutreachAgentScope = typeof OUTREACH_AGENT_SCOPES[number]

/**
 * Machine credentials for Hermes and future outreach agents. Only a SHA-256 token hash is
 * persisted; the clear-text token is returned once at creation time. Every credential is bound
 * to one organization, one human principal and an explicit scope allow-list.
 */
export const outreachAgentCredentials = pgTable('outreach_agent_credentials', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    principalUserId: uuid('principal_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    scopes: jsonb('scopes').$type<OutreachAgentScope[]>().default([]).notNull(),
    eventCursor: bigint('event_cursor', { mode: 'number' }).default(0).notNull(),
    expiresAt: timestamp('expires_at'),
    revokedAt: timestamp('revoked_at'),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    keyPrefixUnique: uniqueIndex('outreach_agent_credentials_key_prefix_unique').on(table.keyPrefix),
    keyHashUnique: uniqueIndex('outreach_agent_credentials_key_hash_unique').on(table.keyHash),
    idxOrganization: index('idx_outreach_agent_credentials_organization').on(table.organizationId, table.createdAt),
    eventCursorNonNegative: check('outreach_agent_credentials_event_cursor_non_negative', sql`${table.eventCursor} >= 0`),
}))

/** Append-only audit trail for all agent mutations and event acknowledgements. */
export const outreachAgentAuditLog = pgTable('outreach_agent_audit_log', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    credentialId: uuid('credential_id').references(() => outreachAgentCredentials.id, { onDelete: 'set null' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type'),
    resourceId: text('resource_id'),
    requestId: text('request_id'),
    outcome: text('outcome').default('success').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idxOrganizationCreated: index('idx_outreach_agent_audit_org_created').on(table.organizationId, table.createdAt),
    idxCredentialCreated: index('idx_outreach_agent_audit_credential_created').on(table.credentialId, table.createdAt),
    outcomeCheck: check('outreach_agent_audit_outcome_check', sql`${table.outcome} IN ('success', 'denied', 'failed')`),
}))

/**
 * Canonical durable event stream. `sequenceNumber` is the stable polling cursor. Xphere delivery
 * has its own retry lifecycle; Hermes and other agents consume independently via credential cursors.
 */
export const outreachEventOutbox = pgTable('outreach_event_outbox', {
    id: uuid('id').primaryKey().defaultRandom(),
    sequenceNumber: bigint('sequence_number', { mode: 'number' })
        .default(sql`nextval('outreach_event_outbox_sequence_number_seq')`).notNull(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    deduplicationKey: text('deduplication_key').notNull(),
    eventType: text('event_type').notNull(),
    schemaVersion: integer('schema_version').default(1).notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().default({}).notNull(),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
    xphereDeliveryEnabled: boolean('xphere_delivery_enabled').default(true).notNull(),
    xphereDeliveredAt: timestamp('xphere_delivered_at'),
    xphereAttempts: integer('xphere_attempts').default(0).notNull(),
    xphereNextAttemptAt: timestamp('xphere_next_attempt_at').defaultNow().notNull(),
    xphereLastError: text('xphere_last_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    sequenceUnique: uniqueIndex('outreach_event_outbox_sequence_unique').on(table.sequenceNumber),
    deduplicationUnique: uniqueIndex('outreach_event_outbox_deduplication_unique').on(table.organizationId, table.deduplicationKey),
    idxOrganizationSequence: index('idx_outreach_event_outbox_org_sequence').on(table.organizationId, table.sequenceNumber),
    idxXpherePending: index('idx_outreach_event_outbox_xphere_pending').on(table.xphereDeliveredAt, table.xphereNextAttemptAt),
    schemaVersionPositive: check('outreach_event_outbox_schema_version_positive', sql`${table.schemaVersion} >= 1`),
    attemptsNonNegative: check('outreach_event_outbox_attempts_non_negative', sql`${table.xphereAttempts} >= 0`),
}))

export type OutreachAgentCredential = typeof outreachAgentCredentials.$inferSelect
export type NewOutreachAgentCredential = typeof outreachAgentCredentials.$inferInsert
export type OutreachAgentAuditEntry = typeof outreachAgentAuditLog.$inferSelect
export type NewOutreachAgentAuditEntry = typeof outreachAgentAuditLog.$inferInsert
export type OutreachEventOutboxEntry = typeof outreachEventOutbox.$inferSelect
export type NewOutreachEventOutboxEntry = typeof outreachEventOutbox.$inferInsert

// ============================================================
// Durable action approvals (Phase 28) — migration 047
// ============================================================

// 'campaign_enrollment' (migration 078): adding leads to an ACTIVE or PAUSED campaign, which starts real email.
export type OutreachApprovalActionKind = 'prospect_enrichment' | 'campaign_activation' | 'campaign_enrollment'
export type OutreachApprovalStatus = 'requested' | 'approved' | 'rejected' | 'executing' | 'executed' | 'failed' | 'expired' | 'cancelled'

export const outreachActionApprovals = pgTable('outreach_action_approvals', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    requesterAgentCredentialId: uuid('requester_agent_credential_id').references(() => outreachAgentCredentials.id, { onDelete: 'restrict' }),
    requesterUserId: uuid('requester_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
    reviewerUserId: uuid('reviewer_user_id').references(() => users.id, { onDelete: 'restrict' }),
    actionKind: text('action_kind').$type<OutreachApprovalActionKind>().notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').$type<OutreachApprovalStatus>().default('requested').notNull(),
    requestPayload: jsonb('request_payload').$type<Record<string, unknown>>().default({}).notNull(),
    maximumCreditCost: integer('maximum_credit_cost').default(0).notNull(),
    reviewNote: text('review_note'),
    requestedAt: timestamp('requested_at').defaultNow().notNull(),
    reviewedAt: timestamp('reviewed_at'),
    executionStartedAt: timestamp('execution_started_at'),
    executedAt: timestamp('executed_at'),
    expiresAt: timestamp('expires_at').default(sql`now() + interval '24 hours'`).notNull(),
    failureReason: text('failure_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgIdempotencyUnique: uniqueIndex('outreach_action_approvals_org_idempotency_unique').on(
        table.organizationId,
        table.requesterAgentCredentialId,
        table.actionKind,
        table.idempotencyKey,
    ),
    idxOrgStatus: index('idx_outreach_action_approvals_org_status').on(table.organizationId, table.status, table.requestedAt),
    idxResource: index('idx_outreach_action_approvals_resource').on(table.organizationId, table.actionKind, table.resourceId, table.requestedAt),
    actionCheck: check('outreach_action_approvals_action_check', sql`${table.actionKind} IN ('prospect_enrichment', 'campaign_activation', 'campaign_enrollment')`),
    statusCheck: check('outreach_action_approvals_status_check', sql`${table.status} IN ('requested', 'approved', 'rejected', 'executing', 'executed', 'failed', 'expired', 'cancelled')`),
    creditCheck: check('outreach_action_approvals_credit_nonnegative', sql`${table.maximumCreditCost} >= 0`),
}))

export const outreachActionApprovalsRelations = relations(outreachActionApprovals, ({ one }) => ({
    organization: one(organizations, { fields: [outreachActionApprovals.organizationId], references: [organizations.id] }),
    requesterAgentCredential: one(outreachAgentCredentials, { fields: [outreachActionApprovals.requesterAgentCredentialId], references: [outreachAgentCredentials.id] }),
    requesterUser: one(users, { fields: [outreachActionApprovals.requesterUserId], references: [users.id], relationName: 'approvalRequester' }),
    reviewerUser: one(users, { fields: [outreachActionApprovals.reviewerUserId], references: [users.id], relationName: 'approvalReviewer' }),
}))

export type OutreachActionApproval = typeof outreachActionApprovals.$inferSelect
export type NewOutreachActionApproval = typeof outreachActionApprovals.$inferInsert

// ============================================================
// Provider-neutral prospecting pipeline (Phase 27) — migration 046
// ============================================================

// Phase 32 (migration 054): 'xcraper' is the actual production lead source (Google Maps
// via Apify, relayed through Xphere). 'apollo' has never run in production but is kept
// as a possible future provider — see migration 054's header comment.
export type ProspectProviderName = 'apollo' | 'xcraper'
export type ProspectingRunStatus = 'pending' | 'searching' | 'discovered' | 'enriching' | 'ready' | 'imported' | 'failed'
export type ProspectCandidateStatus = 'discovered' | 'enriched' | 'qualified' | 'imported' | 'rejected' | 'failed'
export type ProspectEmailStatus = 'unknown' | 'verified' | 'likely' | 'unavailable' | 'invalid'
export type ProspectScoreTier = 'a' | 'b' | 'c' | 'disqualified'
export type ProspectImportedAs = 'created' | 'existing'

export const outreachIcpProfiles = pgTable('outreach_icp_profiles', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isDefault: boolean('is_default').default(false).notNull(),
    qualificationThreshold: integer('qualification_threshold').default(60).notNull(),
    criteria: jsonb('criteria').$type<Record<string, unknown>>().default({}).notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgNameUnique: uniqueIndex('outreach_icp_profiles_org_name_unique').on(table.organizationId, table.name),
    oneDefaultPerOrg: uniqueIndex('outreach_icp_profiles_one_default_per_org').on(table.organizationId)
        .where(sql`${table.isDefault} = true`),
    thresholdCheck: check('outreach_icp_profiles_threshold_check', sql`${table.qualificationThreshold} BETWEEN 0 AND 100`),
}))

export const prospectingRuns = pgTable('prospecting_runs', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    agentCredentialId: uuid('agent_credential_id').references(() => outreachAgentCredentials.id, { onDelete: 'restrict' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
    icpProfileId: uuid('icp_profile_id').references(() => outreachIcpProfiles.id, { onDelete: 'restrict' }),
    provider: text('provider').$type<ProspectProviderName>().notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').$type<ProspectingRunStatus>().default('pending').notNull(),
    searchFilters: jsonb('search_filters').$type<Record<string, unknown>>().default({}).notNull(),
    scoringCriteria: jsonb('scoring_criteria').$type<Record<string, unknown>>().default({}).notNull(),
    qualificationThreshold: integer('qualification_threshold').default(60).notNull(),
    requestedLimit: integer('requested_limit').default(25).notNull(),
    providerPage: integer('provider_page').default(1).notNull(),
    discoveredCount: integer('discovered_count').default(0).notNull(),
    enrichedCount: integer('enriched_count').default(0).notNull(),
    importedCount: integer('imported_count').default(0).notNull(),
    rejectedCount: integer('rejected_count').default(0).notNull(),
    approvedCreditCeiling: integer('approved_credit_ceiling').default(0).notNull(),
    consumedCreditEstimate: integer('consumed_credit_estimate').default(0).notNull(),
    enrichmentApprovalId: uuid('enrichment_approval_id').references(() => outreachActionApprovals.id, { onDelete: 'restrict' }),
    // Phase 31 (migration 051): stated pre-run hypothesis and measured post-send outcome rollup.
    hypothesis: jsonb('hypothesis').$type<Record<string, unknown>>().default({}).notNull(),
    outcomeEmailed: integer('outcome_emailed').default(0).notNull(),
    outcomeReplied: integer('outcome_replied').default(0).notNull(),
    outcomePositiveReplied: integer('outcome_positive_replied').default(0).notNull(),
    outcomeBounced: integer('outcome_bounced').default(0).notNull(),
    outcomeUnsubscribed: integer('outcome_unsubscribed').default(0).notNull(),
    outcomeLastMeasuredAt: timestamp('outcome_last_measured_at'),
    // Phase 34 (migration 064): NULL means "never measured" -- do NOT default to 0, for the
    // same reason enrichedCount's absence is kept visible (see prospecting.ts). Written by
    // POST /external-runs/:externalRunId/verification.
    verifiedOkCount: integer('verified_ok_count'),
    verifiedAt: timestamp('verified_at'),
    lastError: text('last_error'),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgIdempotencyUnique: uniqueIndex('prospecting_runs_org_idempotency_unique').on(table.organizationId, table.provider, table.idempotencyKey),
    idxOrgCreated: index('idx_prospecting_runs_org_created').on(table.organizationId, table.createdAt),
    idxStatus: index('idx_prospecting_runs_status').on(table.status, table.updatedAt),
    providerCheck: check('prospecting_runs_provider_check', sql`${table.provider} IN ('apollo', 'xcraper')`),
    statusCheck: check('prospecting_runs_status_check', sql`${table.status} IN ('pending', 'searching', 'discovered', 'enriching', 'ready', 'imported', 'failed')`),
    limitCheck: check('prospecting_runs_limit_check', sql`${table.requestedLimit} BETWEEN 1 AND 100`),
    thresholdCheck: check('prospecting_runs_threshold_check', sql`${table.qualificationThreshold} BETWEEN 0 AND 100`),
    hypothesisObject: check('prospecting_runs_hypothesis_object', sql`jsonb_typeof(${table.hypothesis}) = 'object'`),
    outcomeCountsCheck: check('prospecting_runs_outcome_counts_check', sql`${table.outcomeEmailed} >= 0 AND ${table.outcomeReplied} >= 0 AND ${table.outcomePositiveReplied} >= 0 AND ${table.outcomeBounced} >= 0 AND ${table.outcomeUnsubscribed} >= 0`),
}))

export const prospectCandidates = pgTable('prospect_candidates', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    runId: uuid('run_id').references(() => prospectingRuns.id, { onDelete: 'cascade' }).notNull(),
    provider: text('provider').$type<ProspectProviderName>().notNull(),
    externalPersonId: text('external_person_id').notNull(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    title: text('title'),
    seniority: text('seniority'),
    linkedinUrl: text('linkedin_url'),
    location: text('location'),
    companyName: text('company_name'),
    companyDomain: text('company_domain'),
    companyIndustry: text('company_industry'),
    companyEmployeeCount: integer('company_employee_count'),
    email: text('email'),
    emailStatus: text('email_status').$type<ProspectEmailStatus>().default('unknown').notNull(),
    score: integer('score').default(0).notNull(),
    scoreTier: text('score_tier').$type<ProspectScoreTier>().default('disqualified').notNull(),
    scoreBreakdown: jsonb('score_breakdown').$type<Record<string, unknown>>().default({}).notNull(),
    status: text('status').$type<ProspectCandidateStatus>().default('discovered').notNull(),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>().default({}).notNull(),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'restrict' }),
    enrichedAt: timestamp('enriched_at'),
    importedAt: timestamp('imported_at'),
    // Phase 31 (migration 051): whether import created a new lead or matched an existing one.
    importedAs: text('imported_as').$type<ProspectImportedAs>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    runExternalUnique: uniqueIndex('prospect_candidates_run_external_unique').on(table.runId, table.provider, table.externalPersonId),
    idxRunScore: index('idx_prospect_candidates_run_score').on(table.runId, table.score, table.createdAt),
    idxRunStatus: index('idx_prospect_candidates_run_status').on(table.runId, table.status, table.score),
    scoreCheck: check('prospect_candidates_score_check', sql`${table.score} BETWEEN 0 AND 100`),
    statusCheck: check('prospect_candidates_status_check', sql`${table.status} IN ('discovered', 'enriched', 'qualified', 'imported', 'rejected', 'failed')`),
    emailStatusCheck: check('prospect_candidates_email_status_check', sql`${table.emailStatus} IN ('unknown', 'verified', 'likely', 'unavailable', 'invalid')`),
    importedAsCheck: check('prospect_candidates_imported_as_check', sql`${table.importedAs} IS NULL OR ${table.importedAs} IN ('created', 'existing')`),
    providerCheck: check('prospect_candidates_provider_check', sql`${table.provider} IN ('apollo', 'xcraper')`),
}))

export type ProspectAiRecommendation = 'qualified' | 'review' | 'rejected'

export const prospectAiAssessments = pgTable('prospect_ai_assessments', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    candidateId: uuid('candidate_id').references(() => prospectCandidates.id, { onDelete: 'cascade' }).notNull(),
    agentCredentialId: uuid('agent_credential_id').references(() => outreachAgentCredentials.id, { onDelete: 'restrict' }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    modelProvider: text('model_provider').notNull(),
    modelName: text('model_name').notNull(),
    schemaVersion: integer('schema_version').default(1).notNull(),
    candidateInputHash: text('candidate_input_hash').notNull(),
    recommendation: text('recommendation').$type<ProspectAiRecommendation>().notNull(),
    confidence: integer('confidence').notNull(),
    rationale: text('rationale').notNull(),
    personalization: jsonb('personalization').$type<Record<string, unknown>>().default({}).notNull(),
    evidenceFields: jsonb('evidence_fields').$type<string[]>().default([]).notNull(),
    riskFlags: jsonb('risk_flags').$type<string[]>().default([]).notNull(),
    // Phase 31 (migration 051): token accounting, feeds outreach_cost_entries (category llm_tokens).
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idempotencyUnique: uniqueIndex('prospect_ai_assessments_idempotency_unique').on(
        table.organizationId,
        table.agentCredentialId,
        table.candidateId,
        table.idempotencyKey,
    ),
    idxCandidateCreated: index('idx_prospect_ai_assessments_candidate_created').on(table.candidateId, table.createdAt),
    idxOrgRecommendation: index('idx_prospect_ai_assessments_org_recommendation').on(table.organizationId, table.recommendation, table.confidence, table.createdAt),
    recommendationCheck: check('prospect_ai_assessments_recommendation_check', sql`${table.recommendation} IN ('qualified', 'review', 'rejected')`),
    confidenceCheck: check('prospect_ai_assessments_confidence_check', sql`${table.confidence} BETWEEN 0 AND 100`),
}))

// ============================================================
// Prospecting run journey + outreach cost ledger (Phase 31) — migration 051
// ============================================================

// Phase 34 (migration 064) adds 'verify' -- the run-verification event
// (RUN_EVENT_CODES.verify.COMPLETED, prospecting.ts's new /verification route).
export type ProspectingRunEventPhase = 'search' | 'score' | 'enrich' | 'assess' | 'import' | 'outcome' | 'verify'
export type ProspectingRunEventLevel = 'info' | 'warn' | 'error'

/** Append-only narrative of a prospecting run: one namespaced, ordered event per phase transition. */
export const prospectingRunEvents = pgTable('prospecting_run_events', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    runId: uuid('run_id').references(() => prospectingRuns.id, { onDelete: 'cascade' }).notNull(),
    candidateId: uuid('candidate_id').references(() => prospectCandidates.id, { onDelete: 'cascade' }),
    sequenceNumber: bigint('sequence_number', { mode: 'number' })
        .default(sql`nextval('prospecting_run_events_sequence_number_seq')`).notNull(),
    phase: text('phase').$type<ProspectingRunEventPhase>().notNull(),
    level: text('level').$type<ProspectingRunEventLevel>().default('info').notNull(),
    code: text('code').notNull(),
    summary: text('summary'),
    detail: jsonb('detail').$type<Record<string, unknown>>().default({}).notNull(),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    sequenceUnique: uniqueIndex('prospecting_run_events_sequence_unique').on(table.sequenceNumber),
    idxRunSequence: index('idx_prospecting_run_events_run_sequence').on(table.runId, table.sequenceNumber),
    idxOrgCodeOccurred: index('idx_prospecting_run_events_org_code_occurred').on(table.organizationId, table.code, table.occurredAt),
    idxOrgRunPhase: index('idx_prospecting_run_events_org_run_phase').on(table.organizationId, table.runId, table.phase),
    phaseCheck: check('prospecting_run_events_phase_check', sql`${table.phase} IN ('search', 'score', 'enrich', 'assess', 'import', 'outcome', 'verify')`),
    levelCheck: check('prospecting_run_events_level_check', sql`${table.level} IN ('info', 'warn', 'error')`),
    codeCheck: check('prospecting_run_events_code_check', sql`length(btrim(${table.code})) > 0`),
    detailObject: check('prospecting_run_events_detail_object', sql`jsonb_typeof(${table.detail}) = 'object'`),
}))

// Phase 32 (migration 054): 'apollo_credits' was renamed to the provider-agnostic
// 'lead_source' (the `provider` column, e.g. 'apollo'/'apify', already carries the vendor
// distinction) and 'email_verification' was added as its own category. 'result' was added
// as a unit because Apify (the actual production lead source) bills per scraped result,
// not per credit — see migration 054's header comment.
export type OutreachCostCategory = 'lead_source' | 'email_verification' | 'llm_tokens' | 'inbox_subscription' | 'domain' | 'infrastructure'
export type OutreachCostUnit = 'credit' | 'token' | 'month' | 'year' | 'result'
export type OutreachCostBasis = 'actual' | 'estimated' | 'amortized'

/** Price book. A NULL organization_id row is the platform default rate for its category/provider/model. */
export const outreachCostRates = pgTable('outreach_cost_rates', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    category: text('category').$type<OutreachCostCategory>().notNull(),
    unit: text('unit').$type<OutreachCostUnit>().notNull(),
    provider: text('provider'),
    model: text('model'),
    // USD micros (1e-6 USD) — per-token/per-credit prices round to zero in cents.
    unitCostMicros: bigint('unit_cost_micros', { mode: 'number' }).notNull(),
    currency: text('currency').default('usd').notNull(),
    validFrom: timestamp('valid_from').defaultNow().notNull(),
    validTo: timestamp('valid_to'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    idxCategoryProviderModelValid: index('idx_outreach_cost_rates_category_provider_model_valid').on(table.category, table.provider, table.model, table.validFrom),
    categoryCheck: check('outreach_cost_rates_category_check', sql`${table.category} IN ('lead_source', 'email_verification', 'llm_tokens', 'inbox_subscription', 'domain', 'infrastructure')`),
    unitCheck: check('outreach_cost_rates_unit_check', sql`${table.unit} IN ('credit', 'token', 'month', 'year', 'result')`),
    unitCostNonNegative: check('outreach_cost_rates_unit_cost_nonnegative', sql`${table.unitCostMicros} >= 0`),
}))

/**
 * Append-only cost ledger. unit_cost_micros and amount_micros are frozen at write time —
 * a later outreach_cost_rates change never rewrites the historical cost of a past entry.
 */
export const outreachCostEntries = pgTable('outreach_cost_entries', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
    category: text('category').$type<OutreachCostCategory>().notNull(),
    basis: text('basis').$type<OutreachCostBasis>().notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 4 }).notNull(),
    unit: text('unit').$type<OutreachCostUnit>().notNull(),
    unitCostMicros: bigint('unit_cost_micros', { mode: 'number' }).notNull(),
    amountMicros: bigint('amount_micros', { mode: 'number' }).notNull(),
    currency: text('currency').default('usd').notNull(),
    rateId: uuid('rate_id').references(() => outreachCostRates.id, { onDelete: 'set null' }),
    provider: text('provider'),
    model: text('model'),
    runId: uuid('run_id').references(() => prospectingRuns.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    emailAccountId: uuid('email_account_id').references(() => emailAccounts.id, { onDelete: 'set null' }),
    aiRunId: uuid('ai_run_id'),
    assessmentId: uuid('assessment_id'),
    dedupKey: text('dedup_key').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgDedupUnique: uniqueIndex('outreach_cost_entries_org_dedup_unique').on(table.organizationId, table.dedupKey),
    idxOrgOccurred: index('idx_outreach_cost_entries_org_occurred').on(table.organizationId, table.occurredAt),
    idxOrgCategoryOccurred: index('idx_outreach_cost_entries_org_category_occurred').on(table.organizationId, table.category, table.occurredAt),
    idxRun: index('idx_outreach_cost_entries_run').on(table.runId).where(sql`${table.runId} IS NOT NULL`),
    categoryCheck: check('outreach_cost_entries_category_check', sql`${table.category} IN ('lead_source', 'email_verification', 'llm_tokens', 'inbox_subscription', 'domain', 'infrastructure')`),
    basisCheck: check('outreach_cost_entries_basis_check', sql`${table.basis} IN ('actual', 'estimated', 'amortized')`),
    unitCheck: check('outreach_cost_entries_unit_check', sql`${table.unit} IN ('credit', 'token', 'month', 'year', 'result')`),
    quantityNonNegative: check('outreach_cost_entries_quantity_nonnegative', sql`${table.quantity} >= 0`),
    amountNonNegative: check('outreach_cost_entries_amount_nonnegative', sql`${table.amountMicros} >= 0`),
    detailObject: check('outreach_cost_entries_detail_object', sql`jsonb_typeof(${table.detail}) = 'object'`),
}))

export const prospectingRunsRelations = relations(prospectingRuns, ({ one, many }) => ({
    organization: one(organizations, { fields: [prospectingRuns.organizationId], references: [organizations.id] }),
    agentCredential: one(outreachAgentCredentials, { fields: [prospectingRuns.agentCredentialId], references: [outreachAgentCredentials.id] }),
    icpProfile: one(outreachIcpProfiles, { fields: [prospectingRuns.icpProfileId], references: [outreachIcpProfiles.id] }),
    candidates: many(prospectCandidates),
    events: many(prospectingRunEvents),
    costEntries: many(outreachCostEntries),
}))

export const prospectCandidatesRelations = relations(prospectCandidates, ({ one }) => ({
    run: one(prospectingRuns, { fields: [prospectCandidates.runId], references: [prospectingRuns.id] }),
    lead: one(leads, { fields: [prospectCandidates.leadId], references: [leads.id] }),
}))

export const prospectAiAssessmentsRelations = relations(prospectAiAssessments, ({ one }) => ({
    candidate: one(prospectCandidates, { fields: [prospectAiAssessments.candidateId], references: [prospectCandidates.id] }),
    agentCredential: one(outreachAgentCredentials, { fields: [prospectAiAssessments.agentCredentialId], references: [outreachAgentCredentials.id] }),
}))

export const prospectingRunEventsRelations = relations(prospectingRunEvents, ({ one }) => ({
    organization: one(organizations, { fields: [prospectingRunEvents.organizationId], references: [organizations.id] }),
    run: one(prospectingRuns, { fields: [prospectingRunEvents.runId], references: [prospectingRuns.id] }),
    candidate: one(prospectCandidates, { fields: [prospectingRunEvents.candidateId], references: [prospectCandidates.id] }),
}))

export const outreachCostRatesRelations = relations(outreachCostRates, ({ one, many }) => ({
    organization: one(organizations, { fields: [outreachCostRates.organizationId], references: [organizations.id] }),
    entries: many(outreachCostEntries),
}))

export const outreachCostEntriesRelations = relations(outreachCostEntries, ({ one }) => ({
    organization: one(organizations, { fields: [outreachCostEntries.organizationId], references: [organizations.id] }),
    rate: one(outreachCostRates, { fields: [outreachCostEntries.rateId], references: [outreachCostRates.id] }),
    run: one(prospectingRuns, { fields: [outreachCostEntries.runId], references: [prospectingRuns.id] }),
    campaign: one(campaigns, { fields: [outreachCostEntries.campaignId], references: [campaigns.id] }),
    emailAccount: one(emailAccounts, { fields: [outreachCostEntries.emailAccountId], references: [emailAccounts.id] }),
}))

export type ProspectingRunEvent = typeof prospectingRunEvents.$inferSelect
export type NewProspectingRunEvent = typeof prospectingRunEvents.$inferInsert
export type OutreachCostRate = typeof outreachCostRates.$inferSelect
export type NewOutreachCostRate = typeof outreachCostRates.$inferInsert
export type OutreachCostEntry = typeof outreachCostEntries.$inferSelect
export type NewOutreachCostEntry = typeof outreachCostEntries.$inferInsert

export type OutreachIcpProfile = typeof outreachIcpProfiles.$inferSelect
export type NewOutreachIcpProfile = typeof outreachIcpProfiles.$inferInsert
export type ProspectingRun = typeof prospectingRuns.$inferSelect
export type NewProspectingRun = typeof prospectingRuns.$inferInsert
export type ProspectCandidate = typeof prospectCandidates.$inferSelect
export type NewProspectCandidate = typeof prospectCandidates.$inferInsert
export type ProspectAiAssessment = typeof prospectAiAssessments.$inferSelect
export type NewProspectAiAssessment = typeof prospectAiAssessments.$inferInsert

// ============================================================
// Daily territory queue with a budget ceiling (Fase 36) — migration 065
// ============================================================

export type ProspectingTerritoryTemplate = 'standard' | 'enriched'
export type ProspectingTerritoryStatus = 'queued' | 'running' | 'done' | 'paused'

/**
 * The daily engine's queue of (query, location) territories to scrape, one budget-bounded
 * territory per day — see `runDailyProspecting.ts` and its module doc comment for the
 * ordering rules, and migration 065's header for why `lastRunId`/`lastExternalRunId` are two
 * separate columns rather than one FK.
 */
export const prospectingTerritories = pgTable('prospecting_territories', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    query: text('query').notNull(),
    location: text('location').notNull(),
    niche: text('niche').notNull(),
    template: text('template').$type<ProspectingTerritoryTemplate>().notNull(),
    // Lower number = higher priority (runs first) — see migration 065.
    priority: integer('priority').default(100).notNull(),
    status: text('status').$type<ProspectingTerritoryStatus>().default('queued').notNull(),
    maxResults: integer('max_results').notNull(),
    lastRunId: uuid('last_run_id').references(() => prospectingRuns.id, { onDelete: 'set null' }),
    lastExternalRunId: text('last_external_run_id'),
    lastAttemptedAt: timestamp('last_attempted_at'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    orgQueryLocationUnique: uniqueIndex('prospecting_territories_org_query_location_unique').on(table.organizationId, table.query, table.location),
    idxOrgStatusPriority: index('idx_prospecting_territories_org_status_priority').on(table.organizationId, table.status, table.priority),
    idxRunningExternal: index('idx_prospecting_territories_running_external').on(table.organizationId, table.lastExternalRunId)
        .where(sql`${table.status} = 'running' AND ${table.lastExternalRunId} IS NOT NULL`),
    idxLastRun: index('idx_prospecting_territories_last_run').on(table.lastRunId).where(sql`${table.lastRunId} IS NOT NULL`),
    templateCheck: check('prospecting_territories_template_check', sql`${table.template} IN ('standard', 'enriched')`),
    statusCheck: check('prospecting_territories_status_check', sql`${table.status} IN ('queued', 'running', 'done', 'paused')`),
    nicheCheck: check('prospecting_territories_niche_check', sql`${table.niche} ~ '^[a-z][a-z0-9_]*$'`),
    maxResultsCheck: check('prospecting_territories_max_results_check', sql`${table.maxResults} > 0`),
    priorityCheck: check('prospecting_territories_priority_check', sql`${table.priority} > 0`),
}))

export const prospectingTerritoriesRelations = relations(prospectingTerritories, ({ one }) => ({
    organization: one(organizations, { fields: [prospectingTerritories.organizationId], references: [organizations.id] }),
    lastRun: one(prospectingRuns, { fields: [prospectingTerritories.lastRunId], references: [prospectingRuns.id] }),
}))

export type ProspectingTerritory = typeof prospectingTerritories.$inferSelect
export type NewProspectingTerritory = typeof prospectingTerritories.$inferInsert

// ============================================================================
// Warm-up engine (migration 051)
//
// Real mailbox warming: low-volume traffic between the platform's own registered mailboxes
// (email_accounts with warmupSource = 'internal'), with folder detection (Inbox vs Spam), spam
// rescue, threaded replies and end-of-cycle archiving so participating inboxes stay clean. The
// Message-ID is the correlation key on purpose — an `X-Warmup` header would advertise the
// traffic as synthetic to the very providers we are building reputation with.
// ============================================================================

export const warmupMessages = pgTable('warmup_messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Organization of the SENDING account: the mesh is operator-global, rows are tenant-scoped. */
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    fromAccountId: uuid('from_account_id').references(() => emailAccounts.id, { onDelete: 'cascade' }).notNull(),
    toAccountId: uuid('to_account_id').references(() => emailAccounts.id, { onDelete: 'cascade' }).notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject').notNull(),
    messageId: text('message_id').notNull(),
    threadRootMessageId: text('thread_root_message_id'),
    status: text('status').$type<'pending' | 'sent' | 'delivered' | 'rescued' | 'replied' | 'archived' | 'failed'>().default('pending').notNull(),
    sentAt: timestamp('sent_at'),
    detectedAt: timestamp('detected_at'),
    detectedFolder: text('detected_folder').$type<'inbox' | 'spam' | 'missing'>(),
    rescuedAt: timestamp('rescued_at'),
    repliedAt: timestamp('replied_at'),
    archivedAt: timestamp('archived_at'),
    lastError: text('last_error'),
    // Migration 062. attempts=0 means never attempted; a 4xx/unclassifiable send failure bumps
    // attempts and sets nextAttemptAt instead of failing immediately — see lib/warmup/retry.ts.
    attempts: integer('attempts').default(0).notNull(),
    nextAttemptAt: timestamp('next_attempt_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    messageIdUnique: uniqueIndex('warmup_messages_message_id_unique').on(table.messageId),
    idxOrgSent: index('idx_warmup_messages_org_sent').on(table.organizationId, table.sentAt),
    idxFromAccountSent: index('idx_warmup_messages_from_account_sent').on(table.fromAccountId, table.sentAt),
}))

export const warmupMessagesRelations = relations(warmupMessages, ({ one }) => ({
    organization: one(organizations, { fields: [warmupMessages.organizationId], references: [organizations.id] }),
    fromAccount: one(emailAccounts, { fields: [warmupMessages.fromAccountId], references: [emailAccounts.id] }),
    toAccount: one(emailAccounts, { fields: [warmupMessages.toAccountId], references: [emailAccounts.id] }),
}))

export type WarmupMessage = typeof warmupMessages.$inferSelect
export type NewWarmupMessage = typeof warmupMessages.$inferInsert

// ============================================================================
// DMARC aggregate report ingestion (migration 067, Fase 1 — see
// docs/outbound-authentication-audit.md and src/server/lib/dmarc-parser.ts). One row per
// ingested <feedback> document (dmarcReports) plus one row per <record> block inside it
// (dmarcReportRecords) — see the migration's own comments for why these are split and why
// dedup lives on (reportingOrg, reportId, domain) rather than on record content.
// ============================================================================

export const dmarcReports = pgTable('dmarc_reports', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    reportingOrg: text('reporting_org').notNull(),
    reportId: text('report_id').notNull(),
    dateRangeBegin: timestamp('date_range_begin').notNull(),
    dateRangeEnd: timestamp('date_range_end').notNull(),
    sourceMessageId: uuid('source_message_id'),
    recordCount: integer('record_count').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    orgReportDomainUnique: uniqueIndex('dmarc_reports_org_report_domain_unique').on(table.reportingOrg, table.reportId, table.domain),
    idxDomainRange: index('idx_dmarc_reports_domain_range').on(table.domain, table.dateRangeBegin),
    idxCreatedAt: index('idx_dmarc_reports_created_at').on(table.createdAt),
}))

export const dmarcReportRecords = pgTable('dmarc_report_records', {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id').references(() => dmarcReports.id, { onDelete: 'cascade' }).notNull(),
    sourceIp: text('source_ip'),
    messageCount: integer('message_count').default(1).notNull(),
    disposition: text('disposition'),
    /** auth_results/dkim — RAW (pre-alignment) result and signing domain. */
    dkimResult: text('dkim_result'),
    dkimDomain: text('dkim_domain'),
    /** auth_results/spf — RAW (pre-alignment) result and checked domain. */
    spfResult: text('spf_result'),
    spfDomain: text('spf_domain'),
    headerFrom: text('header_from'),
    /** policy_evaluated/dkim and /spf — the ALIGNED verdict, distinct from dkimResult/spfResult
     *  above. See the migration's comment: this is the DKIM-passed vs DMARC-passed distinction. */
    policyDkimAligned: text('policy_dkim_aligned'),
    policySpfAligned: text('policy_spf_aligned'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
    idxReportId: index('idx_dmarc_report_records_report_id').on(table.reportId),
    idxHeaderFrom: index('idx_dmarc_report_records_header_from').on(table.headerFrom),
}))

export const dmarcReportsRelations = relations(dmarcReports, ({ one, many }) => ({
    organization: one(organizations, { fields: [dmarcReports.organizationId], references: [organizations.id] }),
    records: many(dmarcReportRecords),
}))

export const dmarcReportRecordsRelations = relations(dmarcReportRecords, ({ one }) => ({
    report: one(dmarcReports, { fields: [dmarcReportRecords.reportId], references: [dmarcReports.id] }),
}))

export type DmarcReport = typeof dmarcReports.$inferSelect
export type NewDmarcReport = typeof dmarcReports.$inferInsert
export type DmarcReportRecord = typeof dmarcReportRecords.$inferSelect
export type NewDmarcReportRecord = typeof dmarcReportRecords.$inferInsert

// ============================================================================
// Reply alerts (migration 071) — Telegram alerts/reminders for campaign replies
// ============================================================================

export type InboxReplyAlertKind = 'first' | 'reminder' | 'summary'

/**
 * When the last Telegram alert about a conversation went out, and about WHICH inbound reply.
 * Deliberately holds no "pending/read/answered" state: the Unified Inbox tables already say
 * that (outreach_conversations.status/archived_at/last_*_at, outreach_conversation_reads).
 * One row per conversation.
 */
export const inboxReplyAlerts = pgTable('inbox_reply_alerts', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    conversationId: uuid('conversation_id').references(() => outreachConversations.id, { onDelete: 'cascade' }).notNull(),
    /** outreach_conversation_messages.id of the inbound reply the last alert was about. */
    replyMessageId: uuid('reply_message_id').notNull(),
    firstAlertedAt: timestamp('first_alerted_at', { withTimezone: true }).defaultNow().notNull(),
    lastAlertedAt: timestamp('last_alerted_at', { withTimezone: true }).defaultNow().notNull(),
    alertCount: integer('alert_count').default(1).notNull(),
    lastKind: text('last_kind').$type<InboxReplyAlertKind>().default('first').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    conversationUnique: uniqueIndex('inbox_reply_alerts_conversation_unique').on(table.organizationId, table.conversationId),
    kindCheck: check('inbox_reply_alerts_kind_check', sql`${table.lastKind} IN ('first', 'reminder', 'summary')`),
    countCheck: check('inbox_reply_alerts_count_check', sql`${table.alertCount} >= 1`),
}))

export type InboxReplyAlert = typeof inboxReplyAlerts.$inferSelect
export type NewInboxReplyAlert = typeof inboxReplyAlerts.$inferInsert

// ============================================================================
// Microsite mailbox provisioning (migration 081, owned microsites / D-015)
// ============================================================================

/** One row per provisioned microsite domain; links the site to its domain row and info@ mailbox. */
export const micrositeMailDomains = pgTable('microsite_mail_domains', {
    id: uuid('id').primaryKey().defaultRandom(),
    domain: text('domain').notNull(),
    organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
    domainId: uuid('domain_id').references(() => domains.id, { onDelete: 'set null' }),
    siteRef: text('site_ref').notNull(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id, { onDelete: 'set null' }),
    mailboxUserId: uuid('mailbox_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    domainUnique: uniqueIndex('microsite_mail_domains_domain_unique').on(table.domain),
}))

/** Users allowed to open another user's native mailbox in webmail (not over IMAP/SMTP). */
export const mailboxDelegates = pgTable('mailbox_delegates', {
    id: uuid('id').primaryKey().defaultRandom(),
    mailboxId: uuid('mailbox_id').references(() => mailboxes.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    mailboxUserUnique: uniqueIndex('mailbox_delegates_mailbox_user_unique').on(table.mailboxId, table.userId),
}))

/** Append-only audit of provisioning writes. Never holds secrets. */
export const micrositeProvisioningAudit = pgTable('microsite_provisioning_audit', {
    id: uuid('id').primaryKey().defaultRandom(),
    action: text('action').notNull(),
    domain: text('domain').notNull(),
    siteRef: text('site_ref'),
    outcome: text('outcome').$type<'success' | 'denied' | 'failed'>().notNull(),
    detail: jsonb('detail').default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// Transactional e-mail queue (migration 083, docs/transactional-mail.md)
export const transactionalEventSeq = pgSequence('transactional_event_seq')

export const transactionalMessages = pgTable('transactional_messages', {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    contentHash: text('content_hash').notNull(),
    fromEmail: text('from_email').notNull(),
    recipient: text('recipient').notNull(),
    subject: text('subject').notNull(),
    html: text('html'),
    text: text('text'),
    unsubscribeUrl: text('unsubscribe_url').notNull(),
    messageId: text('message_id').notNull(),
    status: text('status').notNull().default('queued'), // queued | sending | delivered_to_server | retry | failed | uncertain
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastCode: text('last_code'),
    lastResponse: text('last_response'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    bouncedAt: timestamp('bounced_at', { withTimezone: true }),
    suppressed: boolean('suppressed').notNull().default(false),
    eventSeq: bigint('event_seq', { mode: 'bigint' }),
    eventAt: timestamp('event_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    orgKeyUnique: uniqueIndex('transactional_messages_org_key_unique').on(table.organizationId, table.idempotencyKey),
    messageIdUnique: uniqueIndex('transactional_messages_message_id_unique').on(table.messageId),
    eventSeqUnique: uniqueIndex('transactional_messages_event_seq_unique').on(table.eventSeq),
    orgCreatedIdx: index('transactional_messages_org_created_idx').on(table.organizationId, table.createdAt),
    dueIdx: index('transactional_messages_due_idx').on(table.organizationId, table.nextAttemptAt)
        .where(sql`status IN ('queued', 'retry')`),
    sendingIdx: index('transactional_messages_sending_idx').on(table.organizationId, table.lockedAt)
        .where(sql`status = 'sending'`),
}))

export const transactionalQueueState = pgTable('transactional_queue_state', {
    organizationId: uuid('organization_id').primaryKey().references(() => organizations.id, { onDelete: 'cascade' }),
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    pauseReason: text('pause_reason'),
    resumedAt: timestamp('resumed_at', { withTimezone: true }),
})
