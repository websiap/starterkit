import { request } from '@/ui/shared'
import { flash } from '../app/flash'

/** Writes, then shows the page as it is now, with `message`. */
export async function act(path: string, method: string, message: string, body?: unknown) {
  await request(`/api/urunjawab/${path}`, method, body)
  flash(message)
  location.reload()
}
