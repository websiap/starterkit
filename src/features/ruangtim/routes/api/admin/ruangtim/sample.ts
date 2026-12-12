import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { answer, invalid, userIdOf } from '../../../../http'

/**
 * Sample data (SPEC "Data contoh"), for the Super User of an empty workspace. POST fills it with a fictional company;
 * `{ demo: true }` gives its people the demo password, and only in `bun run dev` (seed/demo.mjs).
 */
export const POST: Handler<Env> = async c => {
  const body = (await jsonInput(c)) ?? {}
  const demo = import.meta.env.DEV && body.demo === true
  return answer(c, await database(c.env).ruangtimSeedSample(userIdOf(c), demo), 201)
}

/** `{ confirm: 'HAPUS' }`: removes the sample data and everything made while trying it, files included. */
export const DELETE: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const result = await database(c.env).ruangtimResetSample(userIdOf(c), body.confirm)
  if ('error' in result) return answer(c, result)
  if (result.fileKeys.length) await c.env.FILES.delete(result.fileKeys)
  return c.json({ success: true })
}
