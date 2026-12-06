import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// Compares the media records with the R2 bucket (docs/blog/RECOVERY.md): records whose bytes are missing, and objects
// under media/ that no record names. Reads only. Copied from usecase/cms.
export const GET: Handler<Env> = async (c) => {
  const records = await database(c.env).blogMediaKeys()
  const objects = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await c.env.MEDIA.list({ prefix: 'media/', cursor })
    for (const object of page.objects) objects.add(object.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  const named = new Set(records.map((record) => record.key))
  return c.json({
    records: records.length,
    objects: objects.size,
    missing: records.filter((record) => !objects.has(record.key)),
    orphans: [...objects].filter((key) => !named.has(key)).sort(),
  })
}
