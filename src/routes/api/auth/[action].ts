import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput, sessionCookie, sessionToken } from '@/features/auth/http'

export const GET: Handler<Env> = async c => {
  if (c.req.param('action') !== 'me') return c.json({ error: 'Tidak ditemukan.' }, 404)
  return c.json(await database(c.env).authStatus(sessionToken(c)))
}
export const POST: Handler<Env> = async c => {
  const action = c.req.param('action')
  const db = database(c.env)
  const token = sessionToken(c)
  if (action === 'logout') {
    if (token) await db.logout(token)
    sessionCookie(c, '', true)
    return c.json({ success: true })
  }
  if (!['register', 'login', 'password', 'activate'].includes(action!)) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = action === 'password'
    ? await db.changePassword(token, input.currentPassword, input.newPassword)
    : action === 'activate'
      ? await db.activateAccount(input.token, input.password)
      : action === 'register'
        ? await db.register(input.email, input.password, clientKey(c))
        : await db.login(input.email, input.password, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  if ('token' in result) sessionCookie(c, result.token)
  else if (action === 'password' || action === 'logout') sessionCookie(c, '', true)
  return c.json('user' in result ? { user: result.user } : { success: true })
}
