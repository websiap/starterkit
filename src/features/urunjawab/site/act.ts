import { request } from '@/ui/shared'
import { flash } from '../app/flash'

/** Writes, then shows the page as it is now, with `message` (which may depend on the answer). */
export async function act<T>(path: string, method: string, message: string | ((result: T) => string), body?: unknown) {
  const result = await request<T>(`/api/urunjawab/${path}`, method, body)
  flash(typeof message === 'string' ? message : message(result))
  location.reload()
}
