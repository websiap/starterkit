import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, idOf, invalidId, pageMissing } from '@/features/kios/http'

/** Renames a page or shows/hides it: `{ title?, visible? }`. */
export const PATCH: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const body = await jsonInput(c) ?? {}
  return answer(c, await database(c.env).kiosUpdatePage(id, { title: body.title, visible: body.visible }), pageMissing)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  return answer(c, await database(c.env).kiosDeletePage(id), pageMissing)
}
