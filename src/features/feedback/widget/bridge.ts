// The widget's link to the host page and its shared state, used by the boot script and the full widget (browser).
// Messages from the parent are read only from an origin in the product's widget domains (the matcher the loader and
// `frame-ancestors` use); the first one fixes the parent's origin, and replies go only there.
import { originAllowed } from '../contract'
import { tokenKey } from '../portal/format'
import type { WidgetData } from './data'

export const data = JSON.parse(document.getElementById('fw-data')?.textContent || '{}') as WidgetData
export const slug = data.product.slug
/** Opened as a page of its own (a preview or a direct link), not inside a host page. */
export const standalone = window.parent === window

let parentOrigin: string | null = null
type State = { open: boolean; page: { url: string; title: string } | null; identity: number }
let state: State = { open: standalone, page: null, identity: 0 }
const listeners = new Set<() => void>()
export const getState = () => state
export function setState(change: Partial<State>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Sends a message to the host page (the loader). */
export function toParent(message: { type: 'ready' | 'unread' | 'close'; count?: number }) {
  if (parentOrigin) window.parent.postMessage({ fw: 1, ...message }, parentOrigin)
}

/** Whether `event` came from the host page, whose origin is one of the widget domains (and the first one seen). */
export function fromParent(event: MessageEvent): boolean {
  if (standalone || event.source !== window.parent || !originAllowed(event.origin, data.domains)) return false
  parentOrigin ??= event.origin
  return event.origin === parentOrigin
}

// The visitor has a conversation: only then does the hidden widget ask for unread messages.
const conversationKey = `fb:c:${slug}`
export const hasConversation = () => { try { return localStorage.getItem(conversationKey) === '1' } catch { return false } }
export function rememberConversation(value: boolean) {
  try { if (value) localStorage.setItem(conversationKey, '1'); else localStorage.removeItem(conversationKey) } catch { /* storage off */ }
}

/** Forgets this browser's identity: a new token is made on the next write. */
export function forgetToken() {
  try { localStorage.removeItem(tokenKey(slug)) } catch { /* storage off */ }
  rememberConversation(false)
}
