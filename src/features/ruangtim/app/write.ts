import { queryClient, RequestError } from '@/ui/shared'
import { fromWrite, refreshQueue } from './refresh'
import { cachedMe } from './me'

export const refresh = refreshQueue(queryClient)

/** The starter's request() invalidates every mounted query on success. Here the URL determines the affected views. */
export async function write<T>(path: string, method: string, body?: unknown): Promise<T> {
  const owner = cachedMe()?.id
  const form = body instanceof FormData
  const affected = fromWrite(queryClient, path, form ? { targetType: body.get('targetType'), targetId: Number(body.get('targetId')) } : body)
  const finish = refresh.begin(affected)
  let response: Response | undefined
  try {
    response = await fetch(path, {
      method, headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ? body : JSON.stringify(body),
    })
  } finally {
    finish(response?.ok === true && owner === cachedMe()?.id)
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null
    throw new RequestError(data?.error || 'Permintaan gagal. Coba lagi.', response.status, data)
  }
  const data = await response.json() as T
  if (owner !== cachedMe()?.id) throw new Error('Sesi berubah. Muat ulang halaman.')
  return data
}
