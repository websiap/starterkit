import { database, input, reply, route } from '@/features/infaq/http'
import { parseTxQuery, toTxFilter } from '@/features/infaq/filters'
export const GET = route(async c => {
  const db = database(c.env), q = parseTxQuery(new URL(c.req.url).searchParams)
  const [list, detail, links, archivable] = await Promise.all([db.listTransactions(toTxFilter(q)), q.id ? db.transaction(q.id) : null, db.adminListLinks({ limit: 200, sort: 'title', order: 'asc' }), db.archivableExpired()])
  return c.json({ q, list, detail, links: links.data.map(l => ({ id: l.id, title: l.title })), archivable })
})
