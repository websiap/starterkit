import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseFolderInput } from '@/features/flowkit/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const folders = await database(c.env).flowkitListFolders(user.id)
  return c.json({ folders })
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const input = parseFolderInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Nama folder tidak valid (1–80 karakter).' }, 400)
  const folder = await database(c.env).flowkitCreateFolder(user.id, input.name)
  return c.json({ folder }, 201)
}
