// The participant's pages talk to the server through these two functions; a refusal keeps its code.
export class Refused extends Error { constructor(message: string, readonly status: number, readonly code: string) { super(message) } }
/** No answer from this app: no connection, a busy server, or a page put in between. Worth trying again. */
export class Offline extends Error { constructor() { super('Koneksi terputus. Periksa internet, lalu coba lagi.') } }

/**
 * What an answer means. Only this app's own JSON refuses something. Cloudflare's page for a used-up quota, a school network's
 * login page, and a server error say nothing about the exam, so it stays open and tries again.
 */
export function outcome(path: string, status: number, answer: unknown): 'ok' | Offline | Refused {
  const said = answer && typeof answer === 'object' ? answer as { error?: unknown; code?: unknown } : null
  if (status >= 200 && status < 300) return said ? 'ok' : new Offline()
  // The app itself answers 429 only to somebody who logs in.
  if (status >= 500 || typeof said?.error !== 'string' || (status === 429 && path.startsWith('attempts/'))) return new Offline()
  return new Refused(said.error, status, typeof said.code === 'string' ? said.code : '')
}

export async function ask<T>(path: string, method = 'GET', body?: unknown, keepalive = false): Promise<T> {
  let response: Response
  try { response = await fetch(`/api/ujian/p/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), keepalive }) } catch { throw new Offline() }
  const answer = await response.json().catch(() => null) as T | null, meant = outcome(path, response.status, answer)
  if (meant !== 'ok') throw meant
  return answer!
}
export const messageOf = (error: unknown) => error instanceof Refused || error instanceof Offline ? error.message : 'Terjadi kesalahan. Muat ulang halaman.'
