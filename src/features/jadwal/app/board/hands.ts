// The mouse and the arrow keys on the board. Both read the cards (`data-b`) and places (`data-s`) from the page, so no
// card needs handlers of its own. A finger scrolls and taps; only a mouse drags.
import { useEffect, useEffectEvent, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from 'react'

const near = (target: EventTarget | null, name: 'b' | 's') => (target instanceof Element ? target.closest<HTMLElement>(`[data-${name}]`) : null)
/** The card or place at an event, by its number; null for none. */
export const numberAt = (target: EventTarget | null, name: 'b' | 's') => { const text = near(target, name)?.dataset[name]; return text === undefined ? null : Number(text) }

type Drag = { b: number; x: number; y: number; now: [number, number]; card: HTMLElement; ghost: HTMLElement | null }
/**
 * Dragging inside `area`: `pick` when a card is lifted, `over` at each new place, `drop` at the end with the place under
 * the mouse or null. `dragging` is true until the click that follows the drag is over.
 */
export function useDrag(area: RefObject<HTMLElement | null>, on: { pick: (b: number) => void; over: (s: number) => void; drop: (s: number | null) => void }) {
  const drag = useRef<Drag | null>(null), dragging = useRef(false)
  const pick = useEffectEvent(on.pick), over = useEffectEvent(on.over), drop = useEffectEvent(on.drop)
  useEffect(() => {
    let marked: HTMLElement | null = null
    const mark = (place: HTMLElement | null) => {
      if (place === marked) return
      marked?.removeAttribute('data-over')
      place?.setAttribute('data-over', '')
      marked = place
      if (place) over(Number(place.dataset.s))
    }
    const under = ([x, y]: [number, number]) => near(document.elementFromPoint(x, y), 's')
    function down(event: PointerEvent) {
      const card = near(event.target, 'b')
      if (event.pointerType === 'mouse' && event.button === 0 && card && area.current?.contains(card)) drag.current = { b: Number(card.dataset.b), x: event.clientX, y: event.clientY, now: [event.clientX, event.clientY], card, ghost: null }
    }
    function move(event: PointerEvent) {
      const held = drag.current
      if (!held) return
      held.now = [event.clientX, event.clientY]
      if (!held.ghost) {
        if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < 6) return
        dragging.current = true
        const ghost = held.ghost = held.card.cloneNode(true) as HTMLElement
        for (const name of ['data-b', 'aria-label', 'title']) ghost.removeAttribute(name)
        ghost.setAttribute('aria-hidden', 'true')
        Object.assign(ghost.style, { position: 'fixed', zIndex: '80', width: `${Math.min(140, Math.max(56, held.card.offsetWidth))}px`, height: `${Math.min(48, held.card.offsetHeight)}px`, pointerEvents: 'none', boxShadow: '0 8px 20px #0004' })
        document.body.appendChild(ghost)
        document.documentElement.style.cursor = 'grabbing'
        pick(held.b)
        requestAnimationFrame(scroll)
      }
      Object.assign(held.ghost.style, { left: `${event.clientX - 20}px`, top: `${event.clientY - 52}px` })
      mark(under(held.now))
    }
    // A card held near an edge scrolls what is under it, so every day and class can be reached.
    function scroll() {
      const held = drag.current
      if (!held?.ghost) return
      const [x, y] = held.now, box = area.current?.querySelector('[data-scroll]'), rect = box?.getBoundingClientRect()
      const pull = (at: number, from: number, to: number) => (at < from + 56 ? -14 : at > to - 56 ? 14 : 0)
      if (box && rect && y > rect.top - 12 && y < rect.bottom + 12) box.scrollBy(pull(x, rect.left + 72, rect.right), pull(y, rect.top + 44, Math.min(rect.bottom, window.innerHeight)))
      else window.scrollBy(0, pull(y, 56, window.innerHeight))
      mark(under(held.now))
      requestAnimationFrame(scroll)
    }
    function finish(place: HTMLElement | null) {
      const held = drag.current
      drag.current = null
      if (!held?.ghost) return
      held.ghost.remove()
      document.documentElement.style.cursor = ''
      mark(null)
      drop(place ? Number(place.dataset.s) : null)
      setTimeout(() => { dragging.current = false })
    }
    const up = (event: PointerEvent) => finish(under([event.clientX, event.clientY]))
    const cancel = () => finish(null)
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape' && drag.current?.ghost) { event.stopPropagation(); cancel() } }
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    document.addEventListener('keydown', key, true)
    return () => {
      cancel()
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('keydown', key, true)
    }
  }, [area])
  return dragging
}

/** One stop for the Tab key in a group of cards; the arrow keys go to the nearest one in their direction, and while a lesson is chosen, to places. */
export function useArrows<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const box = ref.current
    if (box && !box.querySelector('[tabindex="0"]')) box.querySelector<HTMLElement>('[data-b]')?.setAttribute('tabindex', '0')
  })
  return {
    ref,
    onFocusCapture({ target, currentTarget }: FocusEvent<T>) {
      if (!near(target, 'b') && !near(target, 's')) return
      currentTarget.querySelectorAll('[tabindex="0"]').forEach(item => item.setAttribute('tabindex', '-1'))
      target.setAttribute('tabindex', '0')
    },
    onKeyDown(event: KeyboardEvent<T>) {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key], from = near(event.target, 's') ?? near(event.target, 'b')
      if (!way || !from || event.ctrlKey || event.altKey || event.metaKey) return
      event.preventDefault()
      const centre = (item: Element) => { const { left, top, width, height } = item.getBoundingClientRect(); return [left + width / 2, top + height / 2] as const }
      const places = event.currentTarget.querySelectorAll<HTMLElement>('[data-s]'), [x, y] = centre(from)
      let best: HTMLElement | null = null, least = Infinity
      for (const item of places.length ? places : event.currentTarget.querySelectorAll<HTMLElement>('[data-b]')) {
        const [cx, cy] = centre(item), dx = cx - x, dy = cy - y, along = dx * way[0]! + dy * way[1]!, aside = Math.abs(way[0] ? dy : dx)
        if (item === from || along < 4) continue
        const distance = along + aside * 5
        if (distance < least) { least = distance; best = item }
      }
      best?.focus()
    },
  }
}
