/**
 * Settings of the transactional e-mail route (docs/transactional-mail.md).
 *
 * The three required values must all be present and valid, otherwise the feature is closed: the
 * route answers 503 and no job is scheduled. An unset deploy secret reaches the container as an
 * empty string, which counts as absent.
 */
const REQUIRED = [
    'XMAIL_TRANSACTIONAL_API_KEY',
    'XMAIL_TRANSACTIONAL_ORG_ID',
    'XMAIL_TRANSACTIONAL_FROM_EMAIL',
] as const

/** A ceiling above the caller's own plan (Xphere starts at 20 a day): yesterday's retries land here too. */
export const DEFAULT_DAILY_LIMIT = 30
const MIN_API_KEY_LENGTH = 32

export interface TransactionalConfig {
    apiKey: string
    organizationId: string
    fromEmail: string
    fromName?: string
    dailyLimit: number
}

type EnvLike = Record<string, string | undefined>

const VALID: Record<(typeof REQUIRED)[number], (value: string) => boolean> = {
    XMAIL_TRANSACTIONAL_API_KEY: (value) => value.length >= MIN_API_KEY_LENGTH,
    XMAIL_TRANSACTIONAL_ORG_ID: (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    XMAIL_TRANSACTIONAL_FROM_EMAIL: (value) => /^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value),
}

function dailyLimitOf(env: EnvLike): number | null {
    const raw = env.XMAIL_TRANSACTIONAL_DAILY_LIMIT?.trim()
    if (!raw) return DEFAULT_DAILY_LIMIT
    const value = Number(raw)
    return /^\d+$/.test(raw) && Number.isSafeInteger(value) && value > 0 ? value : null
}

export function describeTransactionalState(env: EnvLike = process.env): {
    enabled: boolean
    partial: boolean
    /** Names (never values) of the settings that are missing or invalid. */
    missing: string[]
} {
    const present = REQUIRED.filter((name) => env[name]?.trim())
    const missing: string[] = REQUIRED.filter((name) => !VALID[name](env[name]?.trim() ?? ''))
    if (dailyLimitOf(env) === null) missing.push('XMAIL_TRANSACTIONAL_DAILY_LIMIT')
    const enabled = missing.length === 0
    return { enabled, partial: !enabled && present.length > 0, missing }
}

export function resolveTransactionalConfig(env: EnvLike = process.env): TransactionalConfig | null {
    if (!describeTransactionalState(env).enabled) return null
    const fromName = env.XMAIL_TRANSACTIONAL_FROM_NAME?.replace(/[\p{Cc}\u2028\u2029]/gu, '').trim()
    return {
        apiKey: env.XMAIL_TRANSACTIONAL_API_KEY!.trim(),
        organizationId: env.XMAIL_TRANSACTIONAL_ORG_ID!.trim().toLowerCase(),
        fromEmail: env.XMAIL_TRANSACTIONAL_FROM_EMAIL!.trim().toLowerCase(),
        fromName: fromName || undefined,
        dailyLimit: dailyLimitOf(env)!,
    }
}
