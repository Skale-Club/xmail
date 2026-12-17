/* Web Push handlers, loaded into the Workbox service worker through `importScripts`
 * (vite.config.ts -> workbox.importScripts). Plain JS on purpose: it is served as is.
 *
 * Payload (src/server/lib/web-push.ts buildNewMailPayload): { title, body, url, tag }.
 */
self.addEventListener('push', (event) => {
    let data = {}
    try {
        data = event.data ? event.data.json() : {}
    } catch {
        data = { body: event.data ? event.data.text() : '' }
    }

    const title = typeof data.title === 'string' && data.title ? data.title : 'New message'
    const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/mail/inbox'

    event.waitUntil(self.registration.showNotification(title, {
        body: typeof data.body === 'string' ? data.body : '',
        tag: typeof data.tag === 'string' && data.tag ? data.tag : undefined,
        icon: '/pwa-icon-192.png',
        badge: '/pwa-icon-192.png',
        data: { url },
    }))
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const target = new URL((event.notification.data && event.notification.data.url) || '/mail/inbox', self.location.origin)

    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        const existing = windows.find((client) => new URL(client.url).origin === target.origin)
        if (existing) {
            try {
                await existing.focus()
                if ('navigate' in existing) {
                    await existing.navigate(target.href)
                    return
                }
            } catch {
                /* fall through to a new window */
            }
        }
        await self.clients.openWindow(target.href)
    })())
})

// A subscription the browser rotates on its own is re-sent by the page on its next open
// (usePushNotifications syncs on load), because this worker has no session token for the API.
