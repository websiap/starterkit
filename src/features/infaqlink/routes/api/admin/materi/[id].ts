import { database, input, reply, route } from '@/features/infaqlink/http'
export const PATCH = route(async c => {
  const b = await input(c), changes: { title?: string; url?: string; active?: boolean } = {}
  if (typeof b.title === 'string') changes.title = b.title
  if (typeof b.url === 'string') changes.url = b.url
  if (typeof b.active === 'boolean') changes.active = b.active
  if (!Object.keys(changes).length) return c.json({ ok: false, error: 'Format data tidak valid.' }, 400)
  return reply(c, await database(c.env).infaqlinkUpdateLink(c.get('user').id, c.req.param('id')!, changes))
})
