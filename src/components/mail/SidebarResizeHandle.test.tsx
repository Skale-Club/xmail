import { useState } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import {
    SIDEBAR_DEFAULT_WIDTH,
    SIDEBAR_MAX_WIDTH,
    SIDEBAR_MIN_WIDTH,
    SIDEBAR_WIDTH_STORAGE_KEY,
    SidebarResizeHandle,
    clampSidebarWidth,
    useSidebarWidth,
} from './SidebarResizeHandle'

function Harness() {
    const { width, setWidth, setDragging } = useSidebarWidth()
    const [dragging, setDraggingState] = useState(false)
    return (
        <div>
            <span data-testid="width">{width}</span>
            <span data-testid="dragging">{String(dragging)}</span>
            <SidebarResizeHandle
                width={width}
                onWidthChange={setWidth}
                onDraggingChange={(value) => { setDragging(value); setDraggingState(value) }}
            />
        </div>
    )
}

const width = () => Number(screen.getByTestId('width').textContent)
const handle = () => screen.getByRole('separator', { name: 'Resize sidebar' })

beforeEach(() => window.localStorage.clear())

describe('SidebarResizeHandle', () => {
    it('clamps widths to the allowed range', () => {
        expect(clampSidebarWidth(10)).toBe(SIDEBAR_MIN_WIDTH)
        expect(clampSidebarWidth(10_000)).toBe(SIDEBAR_MAX_WIDTH)
        expect(clampSidebarWidth(300.4)).toBe(300)
    })

    it('drags the sidebar wider and remembers the width', () => {
        render(<Harness />)
        expect(width()).toBe(SIDEBAR_DEFAULT_WIDTH)

        // jsdom has no PointerEvent: a MouseEvent with the pointer type carries clientX the same way.
        fireEvent(handle(), new MouseEvent('pointerdown', { bubbles: true, clientX: 288 }))
        expect(screen.getByTestId('dragging').textContent).toBe('true')
        fireEvent(handle(), new MouseEvent('pointermove', { bubbles: true, clientX: 340 }))
        fireEvent(handle(), new MouseEvent('pointerup', { bubbles: true, clientX: 340 }))

        expect(width()).toBe(SIDEBAR_DEFAULT_WIDTH + 52)
        expect(screen.getByTestId('dragging').textContent).toBe('false')
        expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe(String(SIDEBAR_DEFAULT_WIDTH + 52))
    })

    it('starts from the saved width, resizes with the keyboard and resets on double click', () => {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '320')
        render(<Harness />)
        expect(width()).toBe(320)

        fireEvent.keyDown(handle(), { key: 'ArrowLeft' })
        expect(width()).toBe(304)
        fireEvent.keyDown(handle(), { key: 'End' })
        expect(width()).toBe(SIDEBAR_MAX_WIDTH)

        fireEvent.doubleClick(handle())
        expect(width()).toBe(SIDEBAR_DEFAULT_WIDTH)
        expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe(String(SIDEBAR_DEFAULT_WIDTH))
    })
})
