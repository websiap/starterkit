import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/schoolpay/http'

/** Leaving or finishing the wizard (needs an academic year). */
export const POST: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayOnboardingFinish(userId(c)))
