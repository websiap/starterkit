import type { Handler } from 'hono'
import { sendAsset } from '@/features/keepit/http'
import type { Env } from '@/server/types'

/** The file, for our own pages: the session instead of an API key. */
export const GET: Handler<Env> = async c => {
  const response = await sendAsset(c, c.get('user').id)
  // Browsers do not open a PDF in a sandbox. It is shown by their own viewer, apart from this site.
  if (response?.headers.get('Content-Type') === 'application/pdf') response.headers.delete('Content-Security-Policy')
  return response ?? c.json({ error: 'Berkas tidak ditemukan.' }, 404)
}
