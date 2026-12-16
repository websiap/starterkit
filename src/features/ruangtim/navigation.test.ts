import { describe, expect, it, vi } from 'vitest'
import { cardNavigation, clearNavigation, navigationMetrics, rememberBoard, recalledBoard, recordPreparation, recordVisit, shouldPrepare } from './app/navigation'
import { bindIntent } from './app/continuity'

describe('navigation continuity', () => {
  it('keeps room filters separate and clears them with the session', () => {
    const filter = { q: '', labels: [], members: [7], due: 'all' as const }
    rememberBoard(1, { view: 'kanban', filter })
    rememberBoard(2, { view: 'list', filter: { ...filter, members: [9] } })
    expect(recalledBoard(1)).toEqual({ view: 'kanban', filter })
    expect(recalledBoard(2)?.view).toBe('list')
    clearNavigation()
    expect(recalledBoard(1)).toBeUndefined()
  })

  it('does not prepare offline, data-saver, fresh or already-running reads', () => {
    const state = { online: true, saveData: false, fetching: false, fresh: false }
    expect(shouldPrepare(state)).toBe(true)
    for (const patch of [{ online: false }, { saveData: true }, { fetching: true }, { fresh: true }]) {
      expect(shouldPrepare({ ...state, ...patch })).toBe(false)
    }
  })

  it('keeps Escape and neighbour navigation available while loading', () => {
    const neighbours = { previous: 3, next: 8 }
    expect(cardNavigation('Escape', neighbours)).toBe('close')
    expect(cardNavigation('ArrowUp', neighbours)).toBe(3)
    expect(cardNavigation('ArrowDown', neighbours)).toBe(8)
    expect(cardNavigation('ArrowDown', { previous: 3, next: null })).toBeNull()
    expect(cardNavigation('Enter', neighbours)).toBeNull()
    expect(cardNavigation('ArrowUp')).toBeNull()
  })

  it('prepares settled pointer and keyboard intent but cancels scrolling touches and departures', async () => {
    vi.useFakeTimers()
    // workerd dispatches directly on a target and rejects the DOM capture option.
    class Target extends EventTarget {
      contains(node: unknown) { return node === this }
      override addEventListener(name: string, listener: EventListenerOrEventListenerObject | null) { super.addEventListener(name, listener) }
      override removeEventListener(name: string, listener: EventListenerOrEventListenerObject | null) { super.removeEventListener(name, listener) }
    }
    vi.stubGlobal('Element', Target)
    vi.stubGlobal('Node', Target)
    vi.stubGlobal('window', globalThis)
    const target = new Target()
    const prepare = vi.fn()
    const stop = bindIntent(target, () => prepare)
    const send = (name: string, fields: object = {}) => {
      const event = new Event(name)
      for (const [key, value] of Object.entries(fields)) Object.defineProperty(event, key, { value })
      target.dispatchEvent(event)
    }
    try {
      send('pointerover', { pointerType: 'mouse' })
      send('pointerout')
      await vi.advanceTimersByTimeAsync(200)
      expect(prepare).not.toHaveBeenCalled()
      send('focusin')
      await vi.advanceTimersByTimeAsync(80)
      expect(prepare).toHaveBeenCalledTimes(1)
      send('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })
      send('pointermove', { clientX: 10, clientY: 30 })
      await vi.advanceTimersByTimeAsync(200)
      expect(prepare).toHaveBeenCalledTimes(1)
      send('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })
      send('scroll')
      await vi.advanceTimersByTimeAsync(200)
      expect(prepare).toHaveBeenCalledTimes(1)
      send('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 })
      await vi.advanceTimersByTimeAsync(120)
      expect(prepare).toHaveBeenCalledTimes(2)
      send('pointerover', { pointerType: 'mouse' })
      await vi.advanceTimersByTimeAsync(160)
      expect(prepare).toHaveBeenCalledTimes(3)
      send('focusin')
      clearNavigation()
      await vi.advanceTimersByTimeAsync(80)
      expect(prepare).toHaveBeenCalledTimes(3)
    } finally {
      stop(); vi.unstubAllGlobals(); vi.useRealTimers()
    }
  })

  it('counts speculative requests and promotes a destination only once', () => {
    clearNavigation()
    recordPreparation('/cards/1')
    recordPreparation('/cards/1')
    recordPreparation('/cards/2')
    recordVisit('/cards/1')
    recordVisit('/cards/1')
    expect(navigationMetrics()).toEqual({ prepared: 3, hits: 1, unused: 2 })
    clearNavigation()
    expect(navigationMetrics()).toEqual({ prepared: 0, hits: 0, unused: 0 })
  })
})
