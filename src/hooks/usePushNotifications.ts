import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch, ApiError } from '../lib/api'

/**
 * New-mail phone notifications (Web Push) for the installed PWA.
 *
 * - Android/desktop Chrome, Edge, Firefox: works in the browser and in the installed app.
 * - iPhone/iPad: only from the app added to the Home Screen (iOS 16.4+). In a Safari tab the push
 *   APIs are missing, so the hook reports `needs-install` there and the UI explains the step.
 * - The permission prompt must come from a tap: `enable()` calls `Notification.requestPermission()`
 *   before any other await, which Safari requires.
 */
export type PushStatus =
    | 'loading'
    | 'unsupported'   // this browser has no Web Push
    | 'needs-install' // iOS in a browser tab: add to Home Screen first
    | 'unavailable'   // the server has push turned off
    | 'denied'        // the user blocked notifications for this site
    | 'off'
    | 'on'

export interface SendTestResult {
    sent: number
    removed: number
    failed: number
}

export function isIosDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
    const ua = nav.userAgent || ''
    if (/iPad|iPhone|iPod/.test(ua)) return true
    // iPadOS reports itself as a Mac; a touch screen gives it away.
    return /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1
}

export function isStandaloneDisplay(): boolean {
    const legacy = (navigator as Navigator & { standalone?: boolean }).standalone === true
    return legacy || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
}

export function hasPushSupport(): boolean {
    return typeof window !== 'undefined'
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window
}

export function urlBase64ToUint8Array(base64: string): Uint8Array {
    const padding = '='.repeat((4 - (base64.length % 4)) % 4)
    const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(normalized)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
    if (!a) return false
    const left = new Uint8Array(a)
    if (left.length !== b.length) return false
    return left.every((value, index) => value === b[index])
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
    try {
        return (await navigator.serviceWorker.getRegistration()) ?? null
    } catch {
        return null
    }
}

async function sendSubscription(subscription: PushSubscription): Promise<void> {
    await apiFetch('/api/push/subscriptions', { method: 'POST', body: JSON.stringify(subscription.toJSON()) })
}

export function usePushNotifications() {
    const [status, setStatus] = useState<PushStatus>('loading')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const publicKeyRef = useRef<Uint8Array | null>(null)

    useEffect(() => {
        let cancelled = false
        const settle = (next: PushStatus) => { if (!cancelled) setStatus(next) }

        void (async () => {
            if (!hasPushSupport()) {
                settle(isIosDevice() && !isStandaloneDisplay() ? 'needs-install' : 'unsupported')
                return
            }
            if (Notification.permission === 'denied') {
                settle('denied')
                return
            }
            try {
                const { publicKey } = await apiFetch<{ publicKey: string }>('/api/push/public-key')
                publicKeyRef.current = urlBase64ToUint8Array(publicKey)
            } catch {
                settle('unavailable')
                return
            }

            const registration = await getRegistration()
            if (!registration) {
                settle('unsupported')
                return
            }
            const existing = await registration.pushManager.getSubscription()
            if (!existing || Notification.permission !== 'granted') {
                settle('off')
                return
            }
            try {
                // Server key changed: the old subscription can never be used again.
                if (publicKeyRef.current && !sameKey(existing.options.applicationServerKey, publicKeyRef.current)) {
                    await existing.unsubscribe()
                    settle('off')
                    return
                }
                // Re-send on every open: covers a browser-rotated subscription and a different
                // user signing in on this device.
                await sendSubscription(existing)
                settle('on')
            } catch {
                settle('off')
            }
        })()

        return () => { cancelled = true }
    }, [])

    const enable = useCallback(async () => {
        setError(null)
        // First await on purpose: Safari only shows the prompt inside the tap's own task.
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') {
            setStatus(permission === 'denied' ? 'denied' : 'off')
            return
        }
        setBusy(true)
        try {
            const key = publicKeyRef.current
            const registration = await getRegistration()
            if (!key || !registration) throw new Error('Notifications are not available right now.')
            const subscription = await registration.pushManager.getSubscription()
                ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource })
            await sendSubscription(subscription)
            setStatus('on')
        } catch (err) {
            setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not turn on notifications.')
        } finally {
            setBusy(false)
        }
    }, [])

    const disable = useCallback(async () => {
        setError(null)
        setBusy(true)
        try {
            const registration = await getRegistration()
            const subscription = await registration?.pushManager.getSubscription()
            if (subscription) {
                const endpoint = subscription.endpoint
                await subscription.unsubscribe()
                await apiFetch('/api/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) })
                    .catch(() => { /* the server drops it on the next 404/410 anyway */ })
            }
            setStatus('off')
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not turn off notifications.')
        } finally {
            setBusy(false)
        }
    }, [])

    const sendTest = useCallback(async (): Promise<SendTestResult | null> => {
        setError(null)
        try {
            return await apiFetch<SendTestResult>('/api/push/test', { method: 'POST' })
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not send a test notification.')
            return null
        }
    }, [])

    return { status, busy, error, enable, disable, sendTest }
}
