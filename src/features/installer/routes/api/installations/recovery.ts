import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { canRecoverAdmin } from '../../../contract'
import { BEARER, rateLimited } from '../../../relay'
import { probeApp, putRecoverySecret, verifiedWorkersHost } from '../../../verify'

// A dedicated endpoint so the relay never accepts arbitrary secret writes or returns a secret response from Cloudflare.
export const POST: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return c.json({ error: 'Hubungkan akun Cloudflare terlebih dahulu.' }, 401)
  const input = await jsonInput(c)
  const id = input?.id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return c.json({ error: 'ID aplikasi tidak valid.' }, 400)
  const app = (await database(c.env).installerListInstallations(c.get('user').id)).find(entry => entry.id === id)
  if (!app) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const host = await verifiedWorkersHost(authorization, app.account_id, app.worker_name).catch(() => null)
  if (!host) return c.json({ error: 'Alamat Worker tidak bisa diverifikasi. Periksa izin atau sambungkan kembali akun Cloudflare Anda.' }, 403)
  if (!canRecoverAdmin(await probeApp(host, true), app.usecase)) {
    return c.json({ error: 'Pemulihan admin belum tersedia untuk aplikasi ini. Pastikan aplikasi sudah disiapkan dan memakai versi yang mendukung pemulihan.' }, 409)
  }
  const expiry = Math.floor(Date.now() / 1000) + 3600
  const random = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
  const code = `${expiry}.${random}`
  const saved = await putRecoverySecret(authorization, app.account_id, app.worker_name, code).catch(() => false)
  if (!saved) return c.json({ error: 'Kode pemulihan tidak bisa dipasang. Pastikan token Cloudflare masih berlaku dan punya izin mengubah Worker ini.' }, 502)
  return c.json({ host, code })
}
