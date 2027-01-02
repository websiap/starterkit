import { changesPages } from '@/features/cms/pages/cache'
import { database } from '@/server/db'

// { home }: { kind: 'list', type } or { kind: 'page', id }.
export const PUT = changesPages(async (c) => {
  const body = await c.req.json().catch(() => null) as { home?: unknown } | null
  const result = await database(c.env).cmsSaveHome(body?.home, c.get('user').id)
  return 'error' in result ? c.json({ error: result.error }, 400) : c.json(result.home)
})
