import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isBusy } from '@/server/lock'
import { jsonInput } from '@/features/auth/http'
import { parseId, parseServerName } from '@/features/servers/contract'
import { badId, badName, notFound, relayOf } from '@/features/servers/relay-client'

const disconnectQuietly = (relay: ReturnType<typeof relayOf>) =>
  relay.disconnect().catch(error => console.error('servers: relay disconnect failed', error))

export const PATCH: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const name = parseServerName(await jsonInput(c))
  if (!name) return badName(c)
  const server = await database(c.env).serversRename(id, name)
  return server ? c.json(server) : notFound(c)
}

/**
 * Removes the server and its grants, and disconnects its agent (its secret is gone with the row).
 * With `?uninstall=1`, asks the connected agent to remove its own files and service first, and only deletes the server
 * after the agent confirms.
 */
export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const db = database(c.env)
  const relay = relayOf(c.env, id)
  const uninstall = c.req.query('uninstall') === '1'
  if (uninstall) {
    const check = await db.serversCheckUninstall(id)
    if (!check.ok) return c.json({ error: check.error, code: check.code }, check.status)
    let outcome
    try {
      outcome = await relay.uninstallAgent(id)
    } catch {
      outcome = {
        status: 'uncertain' as const,
        reason: 'Koneksi ke server terputus sebelum konfirmasi diterima. Belum bisa dipastikan apakah agent sudah tercopot dari server. Anda aman mencoba lagi atau memilih "Hapus dari aplikasi saja".',
      }
    }
    if (outcome.status === 'offline') {
      return c.json({ error: 'Server sedang offline: agent tidak tersambung. Copot agent lewat SSH sebelum menghapus server.', code: 'offline' }, 409)
    }
    if (outcome.status === 'unsupported') {
      return c.json({ error: 'Agent di server ini belum mendukung pencopotan dari aplikasi. Perbarui agent terlebih dahulu atau copot lewat SSH.', code: 'unsupported' }, 409)
    }
    if (outcome.status === 'busy') {
      return c.json({ error: 'Pencopotan agent sedang berjalan di server ini. Tunggu sebentar lalu coba lagi.', code: 'busy' }, 409)
    }
    if (outcome.status === 'wrong_server') {
      return c.json({ error: 'Koneksi agent tidak cocok dengan server ini. Server tidak dihapus.', code: 'uncertain' }, 409)
    }
    if (outcome.status === 'failed') {
      return c.json({ error: outcome.reason, code: 'uninstall_failed' }, 409)
    }
    if (outcome.status === 'uncertain') {
      return c.json({ error: outcome.reason, code: 'uncertain' }, 504)
    }
    // Agent confirmed removal: clear the relay state even if the database delete fails or the row is already gone.
    let deleted: boolean
    try {
      deleted = await db.serversDelete(id)
    } catch (error) {
      await disconnectQuietly(relay)
      return c.json({
        error: 'Agent sudah dicopot dari server, tetapi server masih ada di daftar karena gagal disimpan. Pilih "Hapus dari aplikasi saja" untuk menyelesaikan.',
        code: 'removed_not_deleted',
      }, isBusy(error) ? 503 : 500)
    }
    await disconnectQuietly(relay)
    if (!deleted) return c.json({ error: 'Server tidak ditemukan.', code: 'not_found' }, 404)
    return c.json({ deleted: true, uninstalled: true })
  }
  if (!await db.serversDelete(id)) return notFound(c)
  await relay.disconnect()
  return c.json({ deleted: true })
}
