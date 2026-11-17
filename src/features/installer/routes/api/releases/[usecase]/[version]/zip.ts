import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { USECASE, VERSION } from '../../../../../contract'
import { zipKey } from '../../../../../releases'

// GET /api/releases/:usecase/:version/zip: the release zip, same origin for the page, with its SHA-256 in
// X-Release-Sha256 (from the .zip.sha256 file next to it) so the page can check what it unpacks. Needs a session, and
// only the version an admin offers is served.

export const GET: Handler<Env> = async c => {
  const { usecase, version } = c.req.param() as { usecase: string; version: string }
  if (!USECASE.test(usecase) || !VERSION.test(version)) return c.json({ error: 'Rilis tidak ditemukan.' }, 404)
  if ((await database(c.env).installerGetApp(usecase))?.offered_version !== version) return c.json({ error: 'Rilis tidak ditemukan.' }, 404)
  const [zip, sum] = await Promise.all([c.env.RELEASES.get(zipKey(usecase, version)), c.env.RELEASES.get(`${zipKey(usecase, version)}.sha256`)])
  const sha256 = sum ? /^[0-9a-f]{64}/.exec(await sum.text())?.[0] : undefined
  if (!zip || !sha256) {
    await zip?.body.cancel()
    return c.json({ error: 'Rilis tidak ditemukan.' }, 404)
  }
  return new Response(zip.body, {
    headers: { 'Content-Type': 'application/zip', 'Content-Length': String(zip.size), 'X-Release-Sha256': sha256, 'Cache-Control': 'no-store' },
  })
}
