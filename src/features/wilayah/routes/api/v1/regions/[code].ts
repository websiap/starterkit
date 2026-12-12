// GET /api/v1/regions/{code}: a region with its parents, path, and postal codes (docs/wilayah/SPEC.md, "Detail").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { CODE } from '../../../../contract'
import { badRequest, serve } from '../../../../http'
import { regionDetail } from '../../../../lookup'

export function GET(c: Context<Env>) {
  const code = c.req.param('code') ?? ''
  if (!CODE.test(code)) return badRequest(c, 'Kode wilayah tidak valid (contoh: 35.78.01).')
  return serve(c, read => regionDetail(read, code))
}
