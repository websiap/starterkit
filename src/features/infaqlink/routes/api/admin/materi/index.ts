import { database, input, reply, route } from '@/features/infaqlink/http'
import type { LinkSort } from '@/features/infaqlink/links'
import { PAGE_SIZE } from '@/features/infaqlink/filters'
export const GET = route(async c => {
  const p = new URL(c.req.url).searchParams, db = database(c.env), urut = p.get('urut')
  const q: { tab: string; q: string; urut: LinkSort; arah: 'asc' | 'desc'; hal: number } = { tab: p.get('tab') === 'arsip' ? 'arsip' : 'aktif', q: (p.get('q') ?? '').slice(0, 100), urut: urut === 'created_at' || urut === 'title' || urut === 'views' ? urut : 'paid_sum', arah: p.get('arah') === 'asc' ? 'asc' : 'desc', hal: Math.min(Math.max(parseInt(p.get('hal') ?? '1', 10) || 1, 1), 40000) }
  const [list, aktif, arsip] = await Promise.all([db.infaqlinkAdminListLinks({ active: q.tab === 'aktif', q: q.q, sort: q.urut, order: q.arah, limit: PAGE_SIZE, offset: (q.hal - 1) * PAGE_SIZE }), db.infaqlinkAdminListLinks({ active: true, limit: 1 }), db.infaqlinkAdminListLinks({ active: false, limit: 1 })])
  return c.json({ q, data: list.data, total: list.total, counts: { aktif: aktif.total, arsip: arsip.total } })
})
export const POST = route(async c => {
  const b = await input(c)
  return reply(c, await database(c.env).infaqlinkCreateLink(c.get('user').id, { id: typeof b.id === 'string' ? b.id : '', title: typeof b.title === 'string' ? b.title : '', url: typeof b.url === 'string' ? b.url : '' }))
})
