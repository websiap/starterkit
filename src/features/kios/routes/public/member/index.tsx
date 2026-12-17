import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderMember } from '@/features/kios/site/render'

/** Area Pembeli (SPEC 11): sign in with an emailed code, then "Pembelian Saya". */
export const GET: Handler<Env> = (c) => renderMember(c)
