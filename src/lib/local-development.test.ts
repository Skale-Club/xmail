import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { resolveDatabaseTarget } from '../db/database-target'
import { devAllowedHosts } from '../server/lib/dev-outbound-guard'
import { resolveDevelopmentServerAuth } from './development-auth'
import { isLocalDevelopment } from './local-development'

const secret = randomUUID()
const url = `postgresql://xmail_dev:${secret}@dev-postgres:5432/xmail_dev`
const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    XMAIL_DEV_SUPABASE_PROJECT_REF: 'local',
    XMAIL_DEV_DATABASE_URL: url,
    XMAIL_DEV_SUPABASE_URL: 'http://dev-auth:8001',
    XMAIL_DEV_SUPABASE_ANON_KEY: 'dev-anon',
    XMAIL_DEV_SUPABASE_SERVICE_ROLE_KEY: 'dev-service',
    DATABASE_URL: 'postgresql://app@production.internal/xmail',
    SUPABASE_URL: 'https://production.example',
}

describe('local development stack', () => {
    it('uses the local database and login server despite production aliases', () => {
        expect(resolveDatabaseTarget(env)).toEqual({ databaseUrl: url, jobDatabaseUrl: url })
        expect(resolveDevelopmentServerAuth(env)).toEqual({ url: 'http://dev-auth:8001', anonKey: 'dev-anon', serviceRoleKey: 'dev-service' })
        const tunnel = url.replace('dev-postgres:5432', '127.0.0.1:54320')
        expect(resolveDatabaseTarget({ ...env, XMAIL_DEV_DATABASE_URL: tunnel }).databaseUrl).toBe(tunnel)
    })
    it.each([
        ['another host', url.replace('dev-postgres', 'production.example')],
        ['a look-alike host', url.replace('dev-postgres', 'dev-postgres.evil.example')],
        ['a tunnel to production', `postgresql://xmail:${secret}@127.0.0.1:5432/xmail`],
        ['another database', url.replace('/xmail_dev', '/xkedule_dev')],
        ['another role', url.replace('//xmail_dev', '//postgres')],
        ['no password', url.replace(`:${secret}@`, '@')],
        ['driver options', `${url}?host=production.example`],
        ['another protocol', url.replace('postgresql:', 'https:')],
        ['an invalid value', 'invalid'],
    ])('refuses %s for either pool without leaking credentials', (_label, value) => {
        for (const key of ['XMAIL_DEV_DATABASE_URL', 'XMAIL_DEV_DIRECT_URL']) {
            let message = ''
            try { resolveDatabaseTarget({ ...env, [key]: value }) } catch (error) { message = String(error) }
            expect(message).toMatch(/XMAIL_DEV/)
            expect(message).not.toContain(secret)
        }
    })
    it.each([undefined, 'https://abcdefghijklmnopqrst.supabase.co', 'http://dev-auth.evil.example', 'http://dev-auth:8001/path', 'http://a:b@dev-auth:8001'])(
        'refuses %s as the login server', value => {
            expect(() => resolveDevelopmentServerAuth({ ...env, XMAIL_DEV_SUPABASE_URL: value })).toThrow('local development login server')
        })
    it('opens the outbound guard only to the two local servers', () => {
        expect(devAllowedHosts(env).sort()).toEqual(['dev-auth', 'dev-postgres'])
        expect(devAllowedHosts({ ...env, XMAIL_DEV_SUPABASE_URL: 'http://smtp.gmail.com' })).toEqual(['dev-postgres'])
    })
    it('never applies in production or to a hosted project', () => {
        expect(isLocalDevelopment(env)).toBe(true)
        expect(isLocalDevelopment({ ...env, NODE_ENV: 'production' })).toBe(false)
        expect(isLocalDevelopment({ ...env, XMAIL_DEV_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst' })).toBe(false)
    })
})
