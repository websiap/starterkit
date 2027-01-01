import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { AGENT_VERSION, agentOutdated, agentSupportsSelfUpdate, parseId, updateCommand } from '@/features/servers/contract'
import { badId, notFound, relayOf } from '@/features/servers/relay-client'

/**
 * Admin-only per-server agent update. Requires the same recent password confirmation (`srv_reauth`) as opening a
 * terminal, and refuses agents that did not advertise `self_update` in their hello.
 */
export const POST: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const user = c.get('user')
  const db = database(c.env)
  const server = await db.serversGet({ id: user.id, role: user.role }, id)
  if (!server) return notFound(c)
  const reauth = await db.serversReauth(sessionToken(c))
  if (!reauth.until) return c.json({ error: 'Konfirmasi kata sandi dulu.', code: 'reauth' }, 403)
  const relay = relayOf(c.env, id)
  const status = await relay.status()
  if (!status.connected || !status.hello) return c.json({ error: 'Server sedang offline: agent tidak tersambung.' }, 409)
  if (status.uninstalling) return c.json({ error: 'Pencopotan agent sedang berjalan di server ini. Tunggu hingga selesai.' }, 409)
  if (!agentSupportsSelfUpdate(status.hello)) {
    return c.json({ error: `Agent di server ini belum mendukung pembaruan dari halaman ini. Jalankan perintah pembaruan sekali lewat terminal aplikasi ini atau SSH: ${updateCommand(new URL(c.req.url).origin)}` }, 409)
  }
  if (!agentOutdated(status.hello.version)) {
    return c.json({ error: `Agent di server ini sudah versi terbaru (${status.hello.version}).` }, 409)
  }
  const started = await db.serversRequestUpdate(user.id, id, status.hello.version, AGENT_VERSION)
  if ('error' in started) return c.json({ error: started.error }, started.status)
  if (!await relay.requestUpdate(AGENT_VERSION)) {
    await db.serversReportUpdate(id, 'failed', 'Agent terputus sebelum perintah pembaruan terkirim.', undefined, started.update.id)
    return c.json({ error: 'Agent terputus sebelum perintah pembaruan terkirim.' }, 409)
  }
  const open = await db.serversOpenSessions({ id: user.id, role: user.role }, id)
  return c.json({ update: started.update, closed_sessions: open.length }, 202)
}
