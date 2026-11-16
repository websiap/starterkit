import { request, RequestError } from '@/ui/shared'

/** Starter request invalidates every mounted query after a successful mutation. */
export async function adminApi<T = Record<string, unknown>>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  try {
    return await request<T>(url, init.method ?? (init.body === undefined ? 'GET' : 'POST'), init.body)
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) {
      window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    }
    throw error
  }
}
