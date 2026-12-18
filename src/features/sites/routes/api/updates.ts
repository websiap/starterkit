import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf } from '@/features/sites/http'

/** Every update the connected sites' last syncs offer (the Pembaruan page). Stored data only: no site is contacted. */
export const GET: Handler<Env> = async c => c.json(await database(c.env).sitesUpdates(actorOf(c)))
