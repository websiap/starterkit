import { database } from '@/server/db'
import { ownerOnly } from '@/features/sapabot/owner-only'

/** What the bot may do is part of Agen Saya: the owner's alone, like its settings. */
export const POST = ownerOnly('mengubah ini', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { tool?: unknown } | null
  const tool = typeof body?.tool === 'string' ? body.tool.trim() : ''
  const res = await database(c.env).sapabotToggleTool(tool)
  if (!res.ok) return c.json({ error: 'Tool tidak ditemukan.' }, 404)
  return c.json(res)
})
