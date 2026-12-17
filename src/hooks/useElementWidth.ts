import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Tracks the rendered width of an element. Layouts that live inside a resizable pane need this
 * instead of viewport breakpoints (`sm:`), which only know the window width: a wide window with a
 * narrow reading pane would otherwise get the wide layout and overflow.
 * Returns 0 until the first measurement (and in jsdom, which has no layout).
 */
export function useElementWidth<T extends HTMLElement>() {
    const ref = useRef<T>(null)
    const [width, setWidth] = useState(0)

    useLayoutEffect(() => {
        const element = ref.current
        if (!element) return
        setWidth(element.getBoundingClientRect().width)
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(entries => {
            const entry = entries[0]
            if (entry) setWidth(entry.contentRect.width)
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    return [ref, width] as const
}
