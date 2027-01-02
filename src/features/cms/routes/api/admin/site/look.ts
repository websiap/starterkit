import { changesPages } from '@/features/cms/pages/cache'
import { database } from '@/server/db'

// The whole appearance, as the Tampilan screen saves it: name, color, font, footer text, contacts, and social links.
export const PUT = changesPages(async (c) => {
  const result = await database(c.env).cmsSaveLook(await c.req.json().catch(() => null), c.get('user').id)
  return 'error' in result ? c.json(result, 400) : c.json(result.look)
})
