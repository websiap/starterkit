// How the storefront's islands tell the tags what happened. On a page without tags nobody listens, and nothing happens.
import type { TrackedEvent } from '../tracking'

export const TRACK = 'shopkit:track', LEAVE = 'shopkit:leave'

export const track = (event: TrackedEvent) => { window.dispatchEvent(new CustomEvent(TRACK, { detail: event })) }

let leaving = false
/** Between `leave` and the next page: a second click must not add or order again. */
export const isLeaving = () => leaving
window.addEventListener('pageshow', () => { leaving = false })

/** Opens an address after an event: a moment later when tags are running, so what they send is on its way. */
export function leave(url: string) {
  leaving = true
  const running = !window.dispatchEvent(new Event(LEAVE, { cancelable: true }))
  if (running) setTimeout(() => { window.location.href = url }, 300)
  else window.location.href = url
}
