// The portal's (and later the widget's) calls to the visitor API, as one visitor of one product. Browser code.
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

/** A call to `/api/feedback/v/<slug><path>`. Writes make the token first; reads send it only when there is one. */
export async function visitorApi<T>(slug: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = method === 'GET' ? storedToken(slug) : ensureToken(slug)
  const response = await fetch(`/api/feedback/v/${slug}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Feedback-Visitor': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string; code?: string; errors?: Record<string, string> }
  if (!response.ok) throw new VisitorError(data.error || 'Permintaan gagal. Coba lagi.', response.status, data.code, data.errors)
  return data
}
