import { database, input, reply, route } from '@/features/infaq/http'
export const GET = route(async c => c.json({ vouchers: await database(c.env).listVouchers() }))
export const POST = route(async c => {
  const b = await input(c)
  if (b.maxUses != null && typeof b.maxUses !== 'number') return c.json({ ok: false, error: 'Batas pemakaian tidak valid.' }, 400)
  return reply(c, await database(c.env).createVoucher(c.get('user').id, { code: typeof b.code === 'string' ? b.code : '', label: typeof b.label === 'string' ? b.label.slice(0, 120) : '', maxUses: typeof b.maxUses === 'number' ? b.maxUses : null }))
})
