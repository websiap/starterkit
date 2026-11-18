import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { workStylesInput } from '../../../../contract-tasks'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ styles }`: "Tim kamu kerja seperti apa?" in the owner's setup; one room per choice. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const styles = workStylesInput(body)
  if ('error' in styles) return answer(c, styles)
  return answer(c, await database(c.env).ruangtimApplyWorkStyles(userIdOf(c), styles), 201)
}
