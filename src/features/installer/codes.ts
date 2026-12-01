// Issuing a one-time code on a member's Worker (admin recovery, backup export): the installer sets the secret with the
// member's Cloudflare token, after checking the app is theirs and its live build supports the code, and answers the
// code and the verified workers.dev address. It keeps neither.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import type { Installation, Probe } from './contract'
import { BEARER, rateLimited } from './relay'
import { probeApp, putCodeSecret, verifiedWorkersHost, type CodeSecret } from './verify'

export async function issueCode(c: Context<Env>, options: {
  secret: CodeSecret
  lifetimeSeconds: number
  /** Whether the live build supports the code; `unsupported` is the 409 message otherwise. */
  supported: (probe: Probe, app: Installation) => boolean
  unsupported: string
  checkSetup?: boolean
}) {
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
  if (!options.supported(await probeApp(host, options.checkSetup ?? false), app)) return c.json({ error: options.unsupported }, 409)
  const expiry = Math.floor(Date.now() / 1000) + options.lifetimeSeconds
  const random = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
  const code = `${expiry}.${random}`
  const saved = await putCodeSecret(authorization, app.account_id, app.worker_name, options.secret, code).catch(() => false)
  if (!saved) return c.json({ error: 'Kode tidak bisa dipasang di Worker. Pastikan token Cloudflare masih berlaku dan punya izin mengubah Worker ini.' }, 502)
  return c.json({ host, code })
}
