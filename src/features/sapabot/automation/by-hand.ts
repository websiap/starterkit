// "Analisis sekarang" and "Cari perbaikan sekarang": the same work as at night, for a person who waits for the answer.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { finishAnyway } from '../agent/ask'
import { backgroundRefusal } from '../agent/provider'

/** Answers with an error when nothing came of it, and with the result and its `problem` when only a part did. */
export async function runByHand<T extends { problem: string | null }>(
  c: Context<Env>, kind: 'analysis' | 'improvement', run: () => Promise<T>, done: (result: T) => number,
) {
  const db = database(c.env)
  const refusal = backgroundRefusal(await db.sapabotAiConfig())
  if (refusal) return c.json({ error: refusal }, 400)
  if (!(await db.sapabotClaimAiRun(kind))) {
    return c.json({ error: 'Ini sedang berjalan, atau baru saja selesai. Tunggu 1 menit, lalu coba lagi.' }, 429)
  }
  const result = await finishAnyway(c, run().finally(() => db.sapabotEndAiRun(kind)))
  return result.problem && done(result) === 0 ? c.json({ error: result.problem }, 502) : c.json(result)
}
