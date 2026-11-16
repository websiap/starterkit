import { database, input, reply, route } from '@/features/infaqlink/http'
export const PATCH = route(async c => {
  const b = await input(c)
  if (typeof b.active !== 'boolean') return c.json({ ok: false, error: 'Format data tidak valid.' }, 400)
  return reply(c, await database(c.env).infaqlinkSetVoucherActive(c.get('user').id, c.req.param('code')!, b.active))
})
