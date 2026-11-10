import type { Handler } from 'hono'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { respond } from './index'

export const GET: Handler<Env> = async (c) => respond(c, await database(c.env).getExpense(sessionToken(c), c.req.param('id'), c.req.query('accountId')))
export const PUT: Handler<Env> = async (c) => respond(c, await database(c.env).updateExpense(sessionToken(c), c.req.param('id'), await jsonInput(c)))
export const DELETE: Handler<Env> = async (c) => respond(c, await database(c.env).deleteExpense(sessionToken(c), c.req.param('id'), await jsonInput(c)))
