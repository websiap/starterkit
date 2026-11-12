import { database, input, reply, route } from '@/features/infaq/http'
export const GET = route(async c => {
  const transaction = await database(c.env).transaction(c.req.param('id')!)
  return transaction ? c.json({ ok: true, transaction }) : c.json({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404)
})
export const POST = route(async c => {
  const b = await input(c), db = database(c.env), actor = c.get('user').id, id = c.req.param('id')!
  if (b.action === 'recheck') return reply(c, await db.recheckTransaction(actor, id))
  if (b.action === 'cancel' && typeof b.reason === 'string') return reply(c, await db.cancelTransaction(actor, id, b.reason.slice(0, 500)))
  return c.json({ ok: false, error: 'Aksi atau alasan tidak valid.' }, 400)
})
