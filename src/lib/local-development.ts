/**
 * XMAIL_DEV_SUPABASE_PROJECT_REF=local selects the home lab development stack: a
 * plain PostgreSQL (dev-postgres) and a GoTrue login server (dev-auth), or the same
 * two through a loopback SSH tunnel. The fixed `xmail_dev` role and database keep a
 * loopback tunnel to production (role and database `xmail`) from qualifying.
 */
type Environment = Record<string, string | undefined>

export const LOCAL_DEV_REF = 'local'
export const LOCAL_DEV_DATABASE = 'xmail_dev'
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1']

export function isLocalDevelopment(env: Environment): boolean {
    return env.NODE_ENV !== 'production' && env.XMAIL_DEV_SUPABASE_PROJECT_REF?.trim() === LOCAL_DEV_REF
}

export function resolveLocalDatabaseUrl(value: string | undefined): string {
    let url: URL | null = null
    try { url = new URL(value ?? '') } catch { /* reported below, without the value */ }
    if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)
        || !['dev-postgres', ...LOOPBACK_HOSTS].includes(url.hostname)
        || url.username !== LOCAL_DEV_DATABASE || url.pathname !== `/${LOCAL_DEV_DATABASE}`
        || !url.password || url.hash || url.search) {
        throw new Error(`XMAIL_DEV database URL must target the ${LOCAL_DEV_DATABASE} role and database on dev-postgres or loopback, without query options`)
    }
    return url.toString()
}

/** Login server of the local stack (XMAIL_DEV_SUPABASE_URL): an exact http origin, never a hosted project. */
export function resolveLocalAuthOrigin(value: string | undefined): string {
    let url: URL | null = null
    try { url = new URL(value ?? '') } catch { /* reported below */ }
    if (!url || url.protocol !== 'http:' || !['dev-auth', ...LOOPBACK_HOSTS].includes(url.hostname)
        || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('XMAIL_DEV_SUPABASE_URL must be the local development login server')
    }
    return url.origin
}
