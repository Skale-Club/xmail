import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const authority = vi.hoisted(() => ({ current: 'owned' as 'owned' | 'legacy' }))
vi.mock('./browser-auth-authority', () => ({ currentBrowserAuthAuthority: () => authority.current, legacyBrowserAuthConfirmed: () => authority.current === 'legacy',
    lockLegacyBrowserAuth: vi.fn(), resolveBrowserAuthAuthority: async () => authority.current }))

const replace = vi.fn()
const realLocation = window.location
beforeEach(() => {
    replace.mockReset(); sessionStorage.clear()
    // jsdom cannot navigate, so the document load is observed through location.replace.
    vi.stubGlobal('location', { ...realLocation, replace })
})
afterEach(() => { vi.unstubAllGlobals() })

it('loads /auth/identity as a new document so it gets the popup-friendly opener policy', async () => {
    authority.current = 'owned'
    const { redirectToSignIn } = await import('./owned-identity')
    const navigate = vi.fn()
    redirectToSignIn(navigate)
    expect(replace).toHaveBeenCalledWith('/auth/identity')
    expect(navigate).not.toHaveBeenCalled()
})

it('keeps client-side routing for the legacy /login page', async () => {
    authority.current = 'legacy'
    const { redirectToSignIn } = await import('./owned-identity')
    const navigate = vi.fn()
    redirectToSignIn(navigate)
    expect(navigate).toHaveBeenCalledWith('/login')
    expect(replace).not.toHaveBeenCalled()
})
