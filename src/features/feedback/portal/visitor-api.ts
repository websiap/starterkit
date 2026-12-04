// The portal's (and later the widget's) calls to the visitor API, as one visitor of one product. Browser code.
import type { AgentEvent } from '../contract'
import { tokenKey } from './format'

/** The visitor's token for a product, or null before their first write (none is made on a page view). */
export function storedToken(slug: string): string | null {
  try { return localStorage.getItem(tokenKey(slug)) } catch { return null }
}

/** The token, made now when there is none: 32 random bytes, base64url (43 characters). */
export function ensureToken(slug: string): string {
  const stored = storedToken(slug)
  if (stored) return stored
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  try { localStorage.setItem(tokenKey(slug), token) } catch { /* private mode: the token lives for this page only */ }
  return token
}

export class VisitorError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly errors?: Record<string, string>) { super(message) }
}

/**
 * A call to `/api/feedback/v/<slug><path>`. Writes make the token first; reads send it only when there is one. A write
 * the AI answers comes back as an event stream: the promise resolves with its first event's thread or message, and
 * `onEvent` gets an empty `status` (the AI is answering), then the rest, ending with `done` (also sent when the stream breaks).
 */
export async function visitorApi<T>(slug: string, path: string, method = 'GET', body?: unknown, onEvent?: (event: AgentEvent) => void): Promise<T> {
  const token = method === 'GET' ? storedToken(slug) : ensureToken(slug)
  const response = await fetch(`/api/feedback/v/${slug}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Feedback-Visitor': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.ok && response.body && response.headers.get('Content-Type')?.startsWith('text/event-stream')) return readEvents<T>(response.body, onEvent ?? (() => {}))
  const data = await response.json().catch(() => ({})) as T & { error?: string; code?: string; errors?: Record<string, string> }
  if (!response.ok) throw new VisitorError(data.error || 'Permintaan gagal. Coba lagi.', response.status, data.code, data.errors)
  return data
}

function readEvents<T>(body: ReadableStream<Uint8Array>, onEvent: (event: AgentEvent) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let first = true
    let ended = false
    const handle = (event: AgentEvent) => {
      if (first) {
        first = false
        if (event.t === 'thread') resolve(event.thread as T)
        else if (event.t === 'message') resolve(event.message as T)
        else reject(new VisitorError('Jawaban tidak dikenal. Muat ulang.', 500))
        onEvent({ t: 'status', text: '' })
        return
      }
      if (event.t === 'done') ended = true
      onEvent(event)
    }
    void (async () => {
      await readEventStream<AgentEvent>(body, handle).catch(() => { /* the connection broke: the thread is read again below */ })
      if (first) reject(new VisitorError('Koneksi terputus. Coba lagi.', 0))
      else if (!ended) onEvent({ t: 'done' })
    })()
  })
}

/** Reads a `text/event-stream` of JSON events (`data: {...}` blocks) to its end; rejects when the connection breaks. */
export async function readEventStream<E>(body: ReadableStream<Uint8Array>, onEvent: (event: E) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    let end
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const part = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      if (part.startsWith('data: ')) onEvent(JSON.parse(part.slice(6)) as E)
    }
  }
}
