import { useEffect, useLayoutEffect, type RefObject } from 'react'
import { navigationGeneration, recalledPosition, rememberPosition, type Continuity } from './navigation'

/** One settled target at a time. Touch movement and release cancel preparation. */
export function bindIntent(host: EventTarget, resolve: (target: Element) => (() => void) | undefined) {
  let timer: number | undefined
  let target: Element | null = null
  let origin: { x: number; y: number } | undefined
  const cancel = () => { window.clearTimeout(timer); timer = undefined; target = null; origin = undefined }
  const schedule = (element: Element, delay: number) => {
    const generation = navigationGeneration()
    const action = resolve(element)
    if (!action) { cancel(); return }
    window.clearTimeout(timer)
    target = element
    timer = window.setTimeout(() => { timer = undefined; if (generation === navigationGeneration()) action() }, delay)
  }
  const over = (event: Event) => {
    const pointer = event as PointerEvent
    if (pointer.pointerType === 'touch' || !(pointer.target instanceof Element)) return
    schedule(pointer.target, 160)
  }
  const out = (event: Event) => {
    const related = (event as PointerEvent).relatedTarget
    if (related instanceof Node && target?.contains(related)) return
    cancel()
  }
  const focus = (event: Event) => { if (event.target instanceof Element) schedule(event.target, 80) }
  const down = (event: Event) => {
    const pointer = event as PointerEvent
    if (pointer.pointerType !== 'touch' || !(pointer.target instanceof Element)) return
    schedule(pointer.target, 120)
    origin = { x: pointer.clientX, y: pointer.clientY }
  }
  const move = (event: Event) => {
    const pointer = event as PointerEvent
    if (origin && Math.hypot(pointer.clientX - origin.x, pointer.clientY - origin.y) > 8) cancel()
  }
  const listeners = { pointerover: over, pointerout: out, focusin: focus, focusout: cancel, pointerdown: down, pointermove: move, pointerup: cancel, pointercancel: cancel }
  for (const [name, handler] of Object.entries(listeners)) host.addEventListener(name, handler)
  host.addEventListener('scroll', cancel, true)
  return () => {
    cancel()
    for (const [name, handler] of Object.entries(listeners)) host.removeEventListener(name, handler)
    host.removeEventListener('scroll', cancel, true)
  }
}

export function useIntent(root: RefObject<HTMLElement | null> | undefined, resolve: (target: Element) => (() => void) | undefined, ready = true) {
  useEffect(() => {
    const host = root ? root.current : document
    if (host && ready) return bindIntent(host, resolve)
  }, [root, resolve, ready])
}

/** Stable markers keep column offsets valid after sorting; no DOM or account data is persisted. */
export function useContinuity(root: RefObject<HTMLElement | null>, key: string, ready: boolean, pageScroll = true) {
  useLayoutEffect(() => {
    const host = root.current
    if (!host || !ready) return
    const generation = navigationGeneration()
    const saved = recalledPosition(key)
    const state: Continuity = saved ?? { x: window.scrollX, y: window.scrollY, scroll: new Map() }
    const elements = () => host.matches('[data-continuity-key]') ? [host] : host.querySelectorAll<HTMLElement>('[data-continuity-key]')
    if (saved) {
      if (pageScroll) window.scrollTo({ left: saved.x, top: saved.y, behavior: 'instant' })
      for (const element of elements()) {
        const point = saved.scroll.get(element.dataset.continuityKey!)
        if (point) { element.scrollLeft = point[0]; element.scrollTop = point[1] }
      }
      if (saved.focus && !new URLSearchParams(window.location.search).has('kartu') && document.activeElement === document.body) {
        host.querySelector<HTMLElement>(`[data-card-id="${saved.focus}"]:not(tr)`)?.focus({ preventScroll: true })
      }
    }
    const capture = () => {
      state.x = window.scrollX
      state.y = window.scrollY
      for (const element of elements()) state.scroll.set(element.dataset.continuityKey!, [element.scrollLeft, element.scrollTop])
      if (generation === navigationGeneration()) rememberPosition(key, state)
    }
    const focus = (event: FocusEvent) => {
      const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-card-id]') : null
      if (card) state.focus = card.dataset.cardId
    }
    host.addEventListener('scroll', capture, true)
    host.addEventListener('focusin', focus)
    window.addEventListener('scroll', capture, { passive: true })
    return () => {
      capture()
      host.removeEventListener('scroll', capture, true)
      host.removeEventListener('focusin', focus)
      window.removeEventListener('scroll', capture)
    }
  }, [root, key, ready, pageScroll])
}
