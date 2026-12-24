// The participant's pages talk to the server through these two functions; a refusal keeps its code.
export class Refused extends Error { constructor(message: string, readonly status: number, readonly code: string) { super(message) } }
/** No answer at all, or one from a server that is too busy: worth trying again. */
export class Offline extends Error { constructor() { super('Koneksi terputus. Periksa internet, lalu coba lagi.') } }

export async function ask<T>(path: string, method = 'GET', body?: unknown, keepalive = false): Promise<T> {
  let response: Response
  try { response = await fetch(`/api/ujian/p/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), keepalive }) } catch { throw new Offline() }
  const answer = await response.json().catch(() => null) as (T & { error?: string; code?: string }) | null
  if (response.status >= 500 || (!answer && response.ok)) throw new Offline()
  if (!response.ok) throw new Refused(answer?.error ?? 'Permintaan gagal. Coba lagi.', response.status, answer?.code ?? '')
  return answer!
}
export const messageOf = (error: unknown) => error instanceof Refused || error instanceof Offline ? error.message : 'Terjadi kesalahan. Muat ulang halaman.'
