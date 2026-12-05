import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/schoolpay/http'

/** Bendahara: the onboarding facts (SPEC 13): state, steps, whether a reset is allowed. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayOnboarding(userId(c)))
