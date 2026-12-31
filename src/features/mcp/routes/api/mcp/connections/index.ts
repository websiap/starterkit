import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { MAX_TOKEN_NAME, parseManualScopes, parseTokenDays, parseTokenName, type McpListing } from '@/features/mcp/contract'
import { navLabel } from '@/app.config'
import { t } from '@/locale'

// The signed-in user's own delegated connections. Never another user's. `endpoint` is the address to give an AI app, or
// null while MCP is off, so the page can say which of the two it is without another request.
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [connections, meta] = await Promise.all([db.mcpListConnections(c.get('user').id), db.mcpMetadata()])
  const open = !!meta && (meta.access === 'user' || c.get('user').role === 'admin')
  return c.json({ connections, endpoint: meta?.resource ?? null, canCreateToken: open && meta.codingAgents, ...(meta && { clients: open ? meta.clients : [] }) } satisfies McpListing)
}

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const scopes = parseManualScopes(input?.scope)
  if (!scopes) return c.json({ error: t('Pilih akses baca atau baca dan tulis.') }, 400)
  const days = parseTokenDays(input?.days, scopes)
  if (!days) return c.json({ error: t('Pilih masa berlaku yang tersedia. Token baca dan tulis berlaku paling lama 90 hari.') }, 400)
  const name = parseTokenName(input?.name)
  if (name === null) return c.json({ error: t('Nama token paling panjang {max} karakter, tanpa karakter kontrol.', { max: MAX_TOKEN_NAME }) }, 400)
  const result = await database(c.env).mcpCreateManualToken(c.get('user').id, { scopes, days, name })
  if ('error' in result) return result.error === 'too_many_grants'
    ? c.json({ error: t('Terlalu banyak koneksi aktif. Cabut salah satu di halaman {mcp} lalu coba lagi.', { mcp: navLabel('/app/mcp', t('Koneksi MCP')) }) }, 409)
    : c.json({ error: t('Token akses MCP tidak diizinkan.') }, 403)
  return c.json(result, 201)
}
