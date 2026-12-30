import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { respond } from '@/features/armada/http'
import { numberSearch } from '@/features/armada/phone'
import { database } from '@/server/db'

/** The starter's list of accounts, which matches `q` with the stored login: a number typed any common way is turned into that form first. */
export const GET: Handler<Env> = async (c) => {
  const params = new URL(c.req.url).searchParams
  params.set('q', numberSearch((params.get('q') ?? '').trim()))
  return respond(c, await database(c.env).listUsers(sessionToken(c), params.toString()))
}
