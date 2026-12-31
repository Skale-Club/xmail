/**
 * Express `/api` authentication middleware.
 *
 * Extracted from server/index.ts so it can be exercised directly in tests. It resolves,
 * in order:
 *   1. explicitly public routes (method + path bound);
 *   2. machine-to-machine service-key auth for `/api/outreach/*` (bound principal + org);
 *   3. Supabase JWT bearer auth (the normal path).
 *
 * On every request it first strips the internal service-principal markers so a client can
 * never forge them, and this middleware is the ONLY place that overwrites the trusted
 * `x-user-id` header from a verified identity.
 */
import type { RequestHandler } from 'express'
import { resolveUserFromToken } from './auth-cache'
import {
    applyServicePrincipal,
    resolveServiceAuthConfig,
    SERVICE_KEY_HEADER,
    timingSafeEqualStr,
} from './service-auth'
import { SERVICE_ORGANIZATION_HEADER, SERVICE_PRINCIPAL_HEADER } from './outreach-access'
import { authenticateOutreachAgent, stripAgentHeaders } from './agent-auth'
import { admitOwnedIdentity } from './identity/api-admission'
import { browserAuthAuthority } from './identity/browser-auth-authority'

// SEC — each entry binds a METHOD to a path. Matching on path alone would make a route
// public for writes just because it is public for reads (see the branding write bypass note
// this replaced).
const PUBLIC_ROUTES: { method: string; path: string }[] = [
    { method: 'GET', path: '/api/auth/authority' },
    { method: 'POST', path: '/api/auth/login' },
    { method: 'POST', path: '/api/auth/register' },
    { method: 'POST', path: '/api/auth/reset-password' },
    { method: 'POST', path: '/api/auth/refresh' },
    { method: 'GET', path: '/api/system/branding' },
    { method: 'GET', path: '/api/system/mail-server-info' },
    // Read-only alert-credential handoff for the external uptime probe, which runs on
    // GitHub Actions and has no Supabase user to authenticate as. It is NOT unauthenticated:
    // the handler requires an `x-monitor-token` matching MONITOR_API_TOKEN through a
    // timing-safe compare, and returns 503 when that variable is unset, so it fails closed.
    // It is listed here because the JWT gate below would otherwise 401 the request before
    // the handler could ever read its own header — which is exactly what happened. The
    // endpoint shipped with migration 023 in May 2026 and was unreachable until 2026-08-30:
    // dead twice over, since MONITOR_API_TOKEN was also unset everywhere.
    { method: 'GET', path: '/api/admin/integrations/monitor-config' },
]

// GET-only autodiscover config (Apple .mobileconfig); a prefix because the path carries a query.
const PUBLIC_GET_PREFIXES = ['/api/system/mail-config/']

export function createApiAuthMiddleware(): RequestHandler {
    return async (req, res, next) => {
        const path = req.originalUrl.split('?')[0]

        // The trusted identity headers are set only below, after a Supabase/service/agent
        // token is verified. Strip any client-supplied copies FIRST — before the public-route
        // check — so a public handler (or a route we later add to PUBLIC_ROUTES) can never
        // see a caller-forged identity in x-user-id / x-user-*.
        delete req.headers['x-user-id']
        delete req.headers['x-user-email']
        delete req.headers['x-user-first-name']
        delete req.headers['x-user-last-name']
        delete req.headers['x-user-email-verified']

        // Internal service markers are set only by this middleware after the service key is
        // verified. Strip any client-supplied copies so they can never be forged.
        delete req.headers[SERVICE_PRINCIPAL_HEADER]
        delete req.headers[SERVICE_ORGANIZATION_HEADER]
        stripAgentHeaders(req)

        if (PUBLIC_ROUTES.some((r) => r.method === req.method && r.path === path)) {
            return next()
        }
        // Server-to-server microsite provisioning API: authenticated by its own dedicated bearer
        // secret inside routes/provisioning.ts (fails closed: 503 when unconfigured, 401 on a bad
        // token). Neither a Supabase session nor the outreach service key may enter here.
        if (path === '/api/provisioning/v1' || path.startsWith('/api/provisioning/v1/')) {
            return next()
        }
        // Transactional e-mail route: same arrangement, its own bearer key inside
        // routes/transactional.ts (503 when unconfigured, 401 on a bad token).
        if (path === '/api/transactional' || path.startsWith('/api/transactional/')) {
            return next()
        }
        if (req.method === 'GET' && PUBLIC_GET_PREFIXES.some((p) => path.startsWith(p))) {
            return next()
        }

        // Capability-scoped machine auth for Hermes and future agents. It is deliberately
        // isolated under /api/agent/outreach: a valid agent token can never enter the broad
        // human/service outreach router.
        if (path === '/api/agent/outreach' || path.startsWith('/api/agent/outreach/')) {
            const result = await authenticateOutreachAgent(req)
            if (!result.ok) return res.status(result.status).json({ error: result.error })
            return next()
        }

        // Machine-to-machine auth for the Xphere orchestrator, which drives outreach
        // server-to-server and cannot hold a Supabase session. Only active when the full
        // service principal is configured (fails closed — a partial/unset config means the
        // bypass does not exist). The verified caller acts ONLY as the server-configured
        // principal and organization; the client cannot pick its own identity or tenant.
        const serviceConfig = resolveServiceAuthConfig()
        if (path.startsWith('/api/outreach/') && serviceConfig) {
            const providedKey = req.headers[SERVICE_KEY_HEADER]
            if (typeof providedKey === 'string' && providedKey.length > 0) {
                if (!timingSafeEqualStr(providedKey, serviceConfig.key)) {
                    return res.status(401).json({ error: 'Unauthorized' })
                }
                // Never let the verified secret travel further with the request.
                delete req.headers[SERVICE_KEY_HEADER]
                const bound = applyServicePrincipal(req, serviceConfig)
                if (!bound.ok) {
                    return res.status(bound.status ?? 403).json(bound.body)
                }
                return next()
            }
        }

        let authority: 'legacy' | 'owned'
        try { authority = browserAuthAuthority(process.env) }
        catch { return res.status(503).json({ error: 'Browser identity authority is unavailable.' }) }
        const owned = await admitOwnedIdentity(req, res)
        if (owned === 'rejected') return
        if (owned === 'authenticated') return next()

        // Public and capability-scoped machine paths were handled above. An
        // absent cookie under owned authority is never permission to try bearer.
        if (authority === 'owned') return res.status(401).json({ error: 'Owned identity authentication is required.' })

        const authHeader = req.headers.authorization
        if (!authHeader?.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized' })
        }

        const token = authHeader.replace('Bearer ', '')
        // SEC-03 — see src/server/lib/auth-cache.ts
        const { user, error } = await resolveUserFromToken(token)

        if (error || !user) {
            return res.status(401).json({ error: error ?? 'Invalid or expired token' })
        }

        // Offboarded users remain in Supabase and in the local database so their mailbox
        // history is preserved. The admin deactivation endpoint sets this server-owned
        // app_metadata flag and invalidates the auth cache, making the block immediate even
        // for an access token that has not expired yet.
        if (user.disabled) {
            return res.status(403).json({ error: 'Account disabled' })
        }

        req.headers['x-user-id'] = user.id
        req.headers['x-user-email'] = user.email ?? ''
        req.headers['x-user-first-name'] = user.firstName
        req.headers['x-user-last-name'] = user.lastName
        req.headers['x-user-email-verified'] = String(user.emailVerified)

        next()
    }
}
