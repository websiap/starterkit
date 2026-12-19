import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseManualScopes } from '@/features/mcp/contract'
import { t } from '@/locale'

// The signed-in user's own delegated connections. Never another user's. `endpoint` is the address to give an AI app, or
// null while MCP is off, so the page can say which of the two it is without another request.
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [connections, meta] = await Promise.all([db.mcpListConnections(c.get('user').id), db.mcpMetadata()])
  const canCreateToken = meta?.codingAgents === true && (meta.access === 'user' || c.get('user').role === 'admin')
  return c.json({ connections, endpoint: meta?.resource ?? null, canCreateToken })
}

export const POST: Handler<Env> = async (c) => {
  const scopes = parseManualScopes((await jsonInput(c))?.scope)
  if (!scopes) return c.json({ error: t('Pilih akses baca atau baca dan tulis.') }, 400)
  const result = await database(c.env).mcpCreateManualToken(c.get('user').id, scopes)
  if ('error' in result) return result.error === 'too_many_grants'
    ? c.json({ error: t('Terlalu banyak koneksi aktif. Cabut salah satu di halaman Koneksi MCP lalu coba lagi.') }, 409)
    : c.json({ error: t('Token akses MCP tidak diizinkan.') }, 403)
  return c.json(result, 201)
}
