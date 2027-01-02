import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { addressErrors, BAD_SAVE, formRefusal, readSave } from '@/features/cms/content-types/http'
import type { previewType } from '@/features/cms/content-types/form-server'

// What saving the form would do, in plain words. Writes nothing.
export const POST: Handler<Env> = async (c) => {
  const save = await readSave(c)
  if (!save) return c.json(BAD_SAVE, 400)
  const errors = addressErrors(save)
  if (errors.length) return formRefusal(c, { errors })
  const result = await database(c.env).cmsPlanType(save) as unknown as ReturnType<typeof previewType>
  return 'plan' in result ? c.json(result.plan) : formRefusal(c, result)
}
