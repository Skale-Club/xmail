import { defineConfig, loadEnv, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import { resolveDevelopmentAuth } from './src/lib/development-auth'
import { isLocalDevelopment } from './src/lib/local-development'

function appConfigPlugin(config: {
    supabaseUrl: string
    supabaseAnonKey: string
    appName: string
    faviconUrl: string
    appleTouchIconUrl: string
    sameOriginAuth: boolean
}): Plugin {
    return {
        name: 'app-config-dev-endpoint',
        configureServer(server) {
            server.middlewares.use('/app-config.js', (_req, res) => {
                res.setHeader('Content-Type', 'application/javascript')
                res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
                res.end(`window.__APP_CONFIG__ = ${JSON.stringify({
                    VITE_SUPABASE_URL: config.supabaseUrl,
                    VITE_SUPABASE_ANON_KEY: config.supabaseAnonKey,
                    VITE_APP_NAME: config.appName,
                })};${config.sameOriginAuth ? ' window.__APP_CONFIG__.VITE_SUPABASE_URL = window.location.origin;' : ''}`)
            })
        },
        transformIndexHtml(html) {
            return html
                .replace(
                    '<link rel="icon" href="/favicon.png" type="image/png" />',
                    `<link rel="icon" href="${config.faviconUrl}" type="image/png" />`
                )
                .replace(
                    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
                    `<link rel="apple-touch-icon" href="${config.appleTouchIconUrl}" />`
                )
        },
    }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode, command, isPreview }) => {
    const env = loadEnv(mode, process.cwd(), '')
    const devAuth = command === 'serve' && !isPreview ? resolveDevelopmentAuth(env) : null
    const supabaseUrl = devAuth?.url || env.VITE_SUPABASE_URL || env.SUPABASE_URL || ''
    const supabaseAnonKey = devAuth?.anonKey || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || ''
    const appName = env.VITE_APP_NAME || 'Xmail'
    // The browser cannot reach the local login server by its internal name: it uses the
    // page origin and the dev server forwards /auth/v1 (localhost, preview.skale.club).
    const sameOriginAuth = devAuth !== null && isLocalDevelopment(env)

    // Built-in icons are bundled with every release. Custom runtime branding may
    // still come from R2, but the install metadata must not depend on a remote
    // storage bucket being provisioned correctly.
    const faviconUrl = '/favicon.png'
    const appleTouchIcon = '/apple-touch-icon.png'

    return {
        plugins: [
            react(),
            appConfigPlugin({ supabaseUrl, supabaseAnonKey, appName, faviconUrl, appleTouchIconUrl: appleTouchIcon, sameOriginAuth }),
            VitePWA({
                registerType: 'autoUpdate',
                includeAssets: ['brand-mark.png', 'favicon.png', 'apple-touch-icon.png', 'pwa-icon-192.png', 'pwa-icon-512.png', 'pwa-maskable-192.png', 'pwa-maskable-512.png'],
                manifest: {
                    name: appName,
                    short_name: 'Mail',
                    description: 'Multi-tenant email server management platform',
                    theme_color: '#6366f1',
                    background_color: '#09090b',
                    display: 'standalone',
                    orientation: 'portrait-primary',
                    scope: '/',
                    start_url: '/',
                    icons: [
                        {
                            src: '/pwa-icon-192.png',
                            sizes: '192x192',
                            type: 'image/png',
                            purpose: 'any',
                        },
                        {
                            src: '/pwa-icon-512.png',
                            sizes: '512x512',
                            type: 'image/png',
                            purpose: 'any',
                        },
                        {
                            src: '/pwa-maskable-192.png',
                            sizes: '192x192',
                            type: 'image/png',
                            purpose: 'maskable',
                        },
                        {
                            src: '/pwa-maskable-512.png',
                            sizes: '512x512',
                            type: 'image/png',
                            purpose: 'maskable',
                        },
                    ],
                },
                workbox: {
                    // The app is server-backed and cannot operate offline. Keep immutable,
                    // content-hashed assets in the precache, but always load document
                    // navigations from the network so a deploy cannot leave an open browser
                    // pinned to an old index.html and its old lazy chunks.
                    globPatterns: ['**/*.{js,css,svg,woff2}'],
                    // Web Push handlers (push + notificationclick) for new-mail notifications.
                    importScripts: ['/push-sw.js'],
                    navigateFallback: null,
                    // Drop precaches from prior builds so old chunk hashes
                    // can't be served after a deploy. Combined with
                    // skipWaiting + clientsClaim this means a new SW
                    // takes over immediately rather than waiting for
                    // every tab to close.
                    cleanupOutdatedCaches: true,
                    skipWaiting: true,
                    clientsClaim: true,
                    runtimeCaching: [
                        {
                            urlPattern: ({ url }: { url: URL }) => url.pathname.startsWith('/api/'),
                            handler: 'NetworkFirst',
                            options: {
                                cacheName: 'api-cache',
                                networkTimeoutSeconds: 10,
                                cacheableResponse: { statuses: [0, 200] },
                            },
                        },
                    ],
                },
            }),
        ],
        resolve: {
            alias: {
                '@': path.resolve(__dirname, './src'),
            },
        },
        define: {
            'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
            'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
            'import.meta.env.VITE_APP_NAME': JSON.stringify(appName),
            'import.meta.env.VITE_BUILD_TIMESTAMP': JSON.stringify(new Date().toISOString()),
        },
        server: {
            port: 9000,
            host: '127.0.0.1',
            proxy: {
                ...(sameOriginAuth ? { '/auth/v1': { target: supabaseUrl, changeOrigin: true } } : {}),
                '/api/auth/identity': {
                    target: 'http://localhost:9001',
                    changeOrigin: false,
                },
                '/api': {
                    target: 'http://localhost:9001',
                    // Owned cookies are bound to the browser-visible origin/Host.
                    changeOrigin: false,
                },
            },
        },
        build: {
            outDir: 'dist/client',
            emptyOutDir: true,
            rollupOptions: {
                output: {
                    // Vite 8 bundles with rolldown, which dropped the object form of
                    // `manualChunks` — it fails the build with "manualChunks is not a
                    // function" — and accepts only the id-based function. Same six vendor
                    // chunks as before, keyed on the package directory so a nested copy
                    // under another package's node_modules lands in the same chunk as the
                    // hoisted one. `scheduler` and `quill` are named explicitly because
                    // they are the transitive halves of react-dom and react-quill-new: the
                    // old object form pulled them in via the dependency closure, which an
                    // id-based function does not do on its own.
                    manualChunks(id: string) {
                        const match = id.replace(/\\/g, '/').match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)
                        if (!match) return
                        switch (match[1]) {
                            case 'react':
                            case 'react-dom':
                            case 'scheduler':
                                return 'vendor-react'
                            case 'wouter':
                                return 'vendor-router'
                            case '@tanstack/react-query':
                                return 'vendor-query'
                            case 'lucide-react':
                            case 'clsx':
                            case 'tailwind-merge':
                                return 'vendor-ui'
                            case 'react-quill-new':
                            case 'quill':
                                return 'vendor-quill'
                            case 'date-fns':
                                return 'vendor-date'
                            default:
                                return
                        }
                    },
                },
            },
            chunkSizeWarningLimit: 500,
        },
    }
})
