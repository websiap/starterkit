// GET /api/v1/postal-codes/{kodepos}: the desa of a postal code, by kecamatan (docs/wilayah/SPEC.md, "Postal code lookup").
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { POSTAL_CODE } from '../../../../contract'
import { badRequest, serve } from '../../../../http'
import { postalLookup } from '../../../../lookup'

export function GET(c: Context<Env>) {
  const code = c.req.param('code') ?? ''
  if (!POSTAL_CODE.test(code)) return badRequest(c, 'Kode pos harus 5 angka.')
  return serve(c, read => postalLookup(read, code))
}
