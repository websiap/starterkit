// Requests from the public pages. No session: the order's secret token travels as `?t=`.

export class PublicError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new PublicError(data.error || 'Permintaan gagal. Coba lagi.', response.status)
  return data
}

/** The order code from `/checkout/:code`, `/pesanan/:code`, or `/pesanan/:code/tiket/:attendee`, and the token from `?t=`. */
export function orderFromUrl() {
  const [, , code = '', , attendee = ''] = location.pathname.split('/')
  return { code: decodeURIComponent(code).toUpperCase(), attendee: decodeURIComponent(attendee), token: new URLSearchParams(location.search).get('t') ?? '' }
}

export const orderUrl = (code: string, token: string) => `/pesanan/${code}?t=${encodeURIComponent(token)}`
export const checkoutUrl = (code: string, token: string) => `/checkout/${code}?t=${encodeURIComponent(token)}`
export const orderApi = (code: string, token: string, rest = '') => `/api/publik/pesanan/${code}${rest}?t=${encodeURIComponent(token)}`
