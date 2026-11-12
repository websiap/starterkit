import { database, input, reply, route } from '@/features/infaq/http'
export const POST = route(async c => {
  const b = await input(c)
  return reply(c, await database(c.env).saveBrandLogo(c.get('user').id, b.dataUrl === undefined ? '' : b.dataUrl))
})
