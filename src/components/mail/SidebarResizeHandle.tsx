import React from 'react'

export const SIDEBAR_WIDTH_STORAGE_KEY = 'xmail:mail:sidebar-width'
export const SIDEBAR_DEFAULT_WIDTH = 288
export const SIDEBAR_MIN_WIDTH = 220
export const SIDEBAR_MAX_WIDTH = 420
const KEYBOARD_STEP = 16

export function clampSidebarWidth(width: number): number {
    return Math.min(Math.max(Math.round(width), SIDEBAR_MIN_WIDTH), SIDEBAR_MAX_WIDTH)
}

function readStoredWidth(): number {
    try {
        const stored = Number(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY))
        if (stored > 0 && Number.isFinite(stored)) return clampSidebarWidth(stored)
    } catch {
        // Storage blocked: default width.
    }
    return SIDEBAR_DEFAULT_WIDTH
}

function storeWidth(width: number) {
    try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width))
    } catch {
        // Not persisted; the width still applies for this session.
    }
}

/** Expanded sidebar width, remembered across reloads. `dragging` lets the sidebar drop its width
 *  transition while the pointer moves it, so it follows the pointer instead of trailing behind. */
export function useSidebarWidth() {
    const [width, setWidth] = React.useState(readStoredWidth)
    const [dragging, setDragging] = React.useState(false)
    return { width, setWidth, dragging, setDragging }
}

interface SidebarResizeHandleProps {
    width: number
    onWidthChange: (width: number) => void
    onDraggingChange: (dragging: boolean) => void
}

/**
 * Draggable right edge of the mail sidebar, built like the list/message divider
 * (ResizablePanels): pointer capture, a wider invisible hit area, arrow keys, and a double click
 * back to the default width.
 */
export function SidebarResizeHandle({ width, onWidthChange, onDraggingChange }: SidebarResizeHandleProps) {
    const drag = React.useRef<{ startX: number; startWidth: number } | null>(null)
    const latest = React.useRef(width)
    latest.current = width

    const commit = (next: number) => {
        const clamped = clampSidebarWidth(next)
        latest.current = clamped
        onWidthChange(clamped)
        return clamped
    }

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault()
        drag.current = { startX: event.clientX, startWidth: latest.current }
        event.currentTarget.setPointerCapture?.(event.pointerId)
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
        onDraggingChange(true)
    }

    const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!drag.current) return
        commit(drag.current.startWidth + event.clientX - drag.current.startX)
    }

    const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!drag.current) return
        drag.current = null
        event.currentTarget.releasePointerCapture?.(event.pointerId)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        onDraggingChange(false)
        storeWidth(latest.current)
    }

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        let next: number | null = null
        if (event.key === 'ArrowLeft') next = latest.current - KEYBOARD_STEP
        else if (event.key === 'ArrowRight') next = latest.current + KEYBOARD_STEP
        else if (event.key === 'Home') next = SIDEBAR_MIN_WIDTH
        else if (event.key === 'End') next = SIDEBAR_MAX_WIDTH
        if (next === null) return
        event.preventDefault()
        storeWidth(commit(next))
    }

    return (
        <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={handleKeyDown}
            onDoubleClick={() => storeWidth(commit(SIDEBAR_DEFAULT_WIDTH))}
            className="absolute inset-y-0 -right-px z-20 w-px cursor-col-resize group select-none touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuenow={width}
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            tabIndex={0}
            title="Drag to resize, double-click to reset"
        >
            {/* Wider invisible hit area (also the touch target) */}
            <div className="absolute inset-y-0 -left-2.5 -right-2.5" />
            {/* Highlight on hover/drag, same as the list/message divider */}
            <div className="absolute inset-0 bg-primary/0 group-hover:bg-primary/40 group-focus-visible:bg-primary/40 transition-colors duration-150" />
        </div>
    )
}
