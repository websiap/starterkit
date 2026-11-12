import { database, input, reply, route } from '@/features/infaq/http'
export const POST = route(async c => {
  const { password, ...changes } = await input(c)
  if (typeof password !== 'string' || !password) return c.json({ ok: false, error: 'Masukkan password Anda.' }, 400)
  return reply(c, await database(c.env).saveDuitku(c.get('user').id, password, changes))
})
