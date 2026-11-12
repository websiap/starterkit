import { database, input, route } from '@/features/infaq/http'
import { checkImportBatch } from '@/features/infaq/import'
export const POST = route(async c => {
  const body = await input(c)
  const total = ['links', 'transactions', 'events'].reduce((sum, key) => sum + (Array.isArray(body[key]) ? body[key].length : 0), 0)
  if (total > 500) return c.json({ ok: false, error: 'Maksimal 500 baris per batch.' }, 413)
  const batch = checkImportBatch(body)
  const counts = await database(c.env).importBatch(c.get('user').id, batch)
  return c.json({ ok: true, counts })
})
