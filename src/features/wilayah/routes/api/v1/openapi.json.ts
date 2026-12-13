// GET /api/v1/openapi.json: the OpenAPI 3.1 document of this installation (docs/wilayah/SPEC.md, "OpenAPI"). Not
// rate-limited and not keyed by the data version: its ETag is the hash of the document, which changes with the app.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { BUILD } from '@/server/build'
import { readJson } from '../../../files'
import { CACHE_CONTROL, hashOf } from '../../../http'
import { openApiDocument } from '../../../openapi'

export async function GET(c: Context<Env>) {
  const origin = new URL(c.req.url).origin
  const attribution = (await readJson<{ attribution: string }>(c.env, origin, 'version.json'))?.attribution ?? null
  const body = JSON.stringify(openApiDocument(`${origin}/api/v1`, BUILD.version, attribution))
  const etag = `"${hashOf(body)}"`
  // The starter sets `Cache-Control: no-store` on the context for every /api response: replace it there (http.ts).
  c.header('Cache-Control', CACHE_CONTROL)
  c.header('ETag', etag)
  if (c.req.header('If-None-Match')?.split(',').some(tag => tag.trim() === etag)) return c.body(null, 304)
  return c.body(body, 200, { 'Content-Type': 'application/json; charset=utf-8' })
}
