// GET /api/v1/search?q=&level=&limit= (docs/wilayah/SPEC.md, "Search"). Public: the plugin's serverApi.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { parseSearchQuery } from '../../../contract'
import { badRequest, serve } from '../../../http'
import { search } from '../../../lookup'

export function GET(c: Context<Env>) {
  const query = parseSearchQuery(new URL(c.req.url).searchParams)
  if ('error' in query) return badRequest(c, query.error)
  return serve(c, read => search(read, query))
}
