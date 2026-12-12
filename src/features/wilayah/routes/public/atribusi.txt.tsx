// /atribusi.txt: the sources and both MIT license texts as plain text (the generated LICENSE-DATA.txt).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { readText } from '../../files'

export async function GET(c: Context<Env>) {
  const notice = await readText(c.env, new URL(c.req.url).origin, 'LICENSE-DATA.txt')
  if (notice === null) return c.text('Data wilayah belum tersedia.\n', 503)
  return c.text(notice, 200, { 'Content-Type': 'text/plain; charset=UTF-8' })
}
