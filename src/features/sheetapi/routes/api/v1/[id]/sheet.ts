import { v1 } from '@/features/sheetapi/auth'
import { findSheet, sheetRange } from '@/features/sheetapi/sheets'

export const POST = v1(async (c, google) => {
  const body = await c.req.json().catch(() => null)
  const title = body?.name
  if (typeof title !== 'string' || !title.trim()) return c.json({ error: 'name is required' }, 400)
  const first = body.first_row
  if (first !== undefined && (!Array.isArray(first) || first.some(cell => typeof cell !== 'string'))) return c.json({ error: 'Invalid first_row' }, 400)
  const id = c.req.param('id')!
  await google.batchUpdate(id, [{ addSheet: { properties: { title } } }])
  if (first?.length) await google.batchUpdateValues(id, [{ range: sheetRange(title, 'A1'), values: [first] }])
  return c.json({ created: 1 }, 201)
})

export const DELETE = v1(async (c, google) => {
  const body = await c.req.json().catch(() => null)
  if (typeof body?.name !== 'string' || !body.name.trim()) return c.json({ error: 'name is required' }, 400)
  const id = c.req.param('id')!
  const { sheetId } = await findSheet(google, id, body.name)
  await google.batchUpdate(id, [{ deleteSheet: { sheetId } }])
  return c.json({ deleted: 1 })
})
