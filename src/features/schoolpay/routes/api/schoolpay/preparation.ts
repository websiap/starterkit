import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/schoolpay/http'

/** "Persiapan tahun ajaran": how far the year after the active one is prepared. Bendahara only. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayPreparation(userId(c)))
