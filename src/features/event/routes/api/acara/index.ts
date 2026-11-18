import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { EventTab } from '@/features/event/contract'
import { database } from '@/server/db'

const TABS: EventTab[] = ['mendatang', 'berakhir', 'arsip']

export const GET: Handler<Env> = async (c) => {
  const tab = TABS.find((t) => t === c.req.query('tab')) ?? 'mendatang'
  const q = (c.req.query('q') ?? '').trim().slice(0, 100)
  return c.json(await database(c.env).eventList(tab, q))
}
