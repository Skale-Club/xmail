import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
    cleanup()
})

// Node 25+ ships its own `localStorage` global, undefined without --localstorage-file. It hides
// jsdom's storage because Vitest does not overwrite existing globals.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window
for (const name of ['localStorage', 'sessionStorage'] as const) {
    if (jsdomWindow && globalThis[name] !== jsdomWindow[name]) {
        Object.defineProperty(globalThis, name, { value: jsdomWindow[name], configurable: true, writable: true })
    }
}
