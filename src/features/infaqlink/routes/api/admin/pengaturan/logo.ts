import { database, input, reply, route } from '@/features/infaqlink/http'
export const POST = route(async c => {
  const b = await input(c)
  return reply(c, await database(c.env).infaqlinkSaveBrandLogo(c.get('user').id, b.dataUrl === undefined ? '' : b.dataUrl))
})
