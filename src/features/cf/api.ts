// The Cloudflare API client every product plugin uses. Runs inside the Durable Object, where the token is decrypted.

export const CF_API = 'https://api.cloudflare.com/client/v4'

/** A failed Cloudflare call. `status` is the HTTP status (0: the network failed); `message` is Indonesian. */
export class CfError extends Error {
  constructor(readonly status: number, message: string, readonly detail = '') {
    super(message)
  }
  /** The token is refused or lacks the permission for this call. */
  get denied() { return this.status === 401 || this.status === 403 }
}

type Envelope<T> = { success?: boolean; errors?: { code?: number; message?: string }[]; result?: T; result_info?: { page?: number; total_pages?: number } }

function failure(status: number, body: Envelope<unknown> | null): CfError {
  const detail = (body?.errors ?? []).map((e) => e.message).filter(Boolean).join('; ')
  if (status === 401 || status === 403) return new CfError(status, 'Cloudflare menolak token ini atau token kurang izin.', detail)
  if (status === 429) return new CfError(status, 'Terlalu banyak permintaan ke Cloudflare. Coba lagi sebentar lagi.', detail)
  if (status === 404) return new CfError(status, 'Tidak ditemukan di Cloudflare.', detail)
  return new CfError(status, detail ? `Cloudflare: ${detail}` : `Cloudflare menjawab ${status}.`, detail)
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<Envelope<T>> {
  let response: Response
  try {
    response = await fetch(CF_API + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
    })
  } catch (error) {
    throw new CfError(0, 'Tidak bisa menghubungi Cloudflare.', String(error))
  }
  const body = await response.json<Envelope<T>>().catch(() => null)
  if (!response.ok || !body || body.success === false) throw failure(response.status, body)
  return body
}

/** One call; returns `result`. */
export async function cfFetch<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  return (await call<T>(token, path, init)).result as T
}

/** Every page of a list endpoint (follows `result_info.total_pages`), at `perPage` items a page. */
export async function cfAll<T>(token: string, path: string, perPage = 50): Promise<T[]> {
  const items: T[] = []
  const sep = path.includes('?') ? '&' : '?'
  for (let page = 1; page <= 1000; page++) {
    const body = await call<T[]>(token, `${path}${sep}page=${page}&per_page=${perPage}`)
    items.push(...(body.result ?? []))
    const total = body.result_info?.total_pages ?? 1
    if (page >= total || !body.result?.length) break
  }
  return items
}

/** Runs `fn` and answers whether it succeeded; a refusal (401/403) or a missing resource is false, other errors throw. */
export async function allowed(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn()
    return true
  } catch (error) {
    if (error instanceof CfError && (error.denied || error.status === 404 || error.status === 400)) return false
    throw error
  }
}
