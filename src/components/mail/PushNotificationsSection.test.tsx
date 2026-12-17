import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PushNotificationsSection } from './PushNotificationsSection'
import { isIosDevice, urlBase64ToUint8Array, type PushStatus } from '../../hooks/usePushNotifications'
import { takeRequestedMailboxId } from '../../hooks/useMailbox'

function renderSection(status: PushStatus, overrides: Partial<React.ComponentProps<typeof PushNotificationsSection>> = {}) {
    const props = {
        status,
        busy: false,
        error: null,
        onEnable: vi.fn(),
        onDisable: vi.fn(),
        onSendTest: vi.fn(async () => ({ sent: 1, removed: 0, failed: 0 })),
        ...overrides,
    }
    render(<PushNotificationsSection {...props} />)
    return props
}

describe('PushNotificationsSection', () => {
    it('renders nothing while loading, unsupported or turned off on the server', () => {
        for (const status of ['loading', 'unsupported', 'unavailable'] as const) {
            const { unmount } = render(
                <PushNotificationsSection status={status} busy={false} error={null} onEnable={vi.fn()} onDisable={vi.fn()} onSendTest={vi.fn()} />,
            )
            expect(screen.queryByTestId('push-notifications')).toBeNull()
            unmount()
        }
    })

    it('explains the Home Screen step on iPhone', () => {
        renderSection('needs-install')
        expect(screen.getByText(/Add to Home Screen/)).toBeTruthy()
        expect(screen.queryByRole('button')).toBeNull()
    })

    it('turns on from a tap', () => {
        const props = renderSection('off')
        fireEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }))
        expect(props.onEnable).toHaveBeenCalledOnce()
    })

    it('sends a test and turns off when on', async () => {
        const props = renderSection('on')
        fireEvent.click(screen.getByRole('button', { name: 'Send test' }))
        await waitFor(() => expect(screen.getByText(/Test sent/)).toBeTruthy())
        fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
        expect(props.onDisable).toHaveBeenCalledOnce()
    })

    it('says when a test reached no device', async () => {
        renderSection('on', { onSendTest: vi.fn(async () => ({ sent: 0, removed: 1, failed: 0 })) })
        fireEvent.click(screen.getByRole('button', { name: 'Send test' }))
        await waitFor(() => expect(screen.getByText(/No device received it/)).toBeTruthy())
    })

    it('tells the user how to unblock when denied', () => {
        renderSection('denied')
        expect(screen.getByText(/blocked for this app/)).toBeTruthy()
    })
})

describe('push helpers', () => {
    it('decodes a base64url VAPID key', () => {
        expect(Array.from(urlBase64ToUint8Array('AQID_-8'))).toEqual([1, 2, 3, 255, 239])
    })

    it('detects iPhone and iPadOS (which reports a Mac with touch)', () => {
        expect(isIosDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5 })).toBe(true)
        expect(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe(true)
        expect(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe(false)
        expect(isIosDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 })).toBe(false)
    })

    it('takes the ?mailbox= parameter once and removes it from the address bar', () => {
        window.history.replaceState(null, '', '/mail/inbox/m1?mailbox=mb-1&x=2#top')
        expect(takeRequestedMailboxId()).toBe('mb-1')
        expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/mail/inbox/m1?x=2#top')
        expect(takeRequestedMailboxId()).toBeNull()
    })
})
