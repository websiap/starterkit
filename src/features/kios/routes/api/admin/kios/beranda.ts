import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { readPeriod } from '@/features/kios/stat'

/** Beranda's numbers, waiting transfers, and setup checklist: `?hari=7|30`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosHome(readPeriod(c.req.query('hari') ?? null)))
