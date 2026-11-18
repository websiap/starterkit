import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { companyInput } from '../../../../contract'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ name, timeZone }`, from the setup card on Beranda. HQ takes the company's name. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = companyInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimSetupCompany(userIdOf(c), input))
}
