import { database, input, reply, route } from '@/features/infaqlink/http'
import { parseTxQuery, toTxFilter } from '@/features/infaqlink/filters'
export const GET = route(async c => {
  const db = database(c.env), q = parseTxQuery(new URL(c.req.url).searchParams)
  const [list, detail, links, archivable] = await Promise.all([db.infaqlinkListTransactions(toTxFilter(q)), q.id ? db.infaqlinkTransaction(q.id) : null, db.infaqlinkAdminListLinks({ limit: 200, sort: 'title', order: 'asc' }), db.infaqlinkArchivableExpired()])
  return c.json({ q, list, detail, links: links.data.map(l => ({ id: l.id, title: l.title })), archivable })
})
