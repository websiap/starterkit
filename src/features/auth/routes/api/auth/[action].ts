import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput, sessionCookie, sessionStatus, sessionToken } from '@/features/auth/http'
import { t } from '@/locale'

export const GET: Handler<Env> = async c => {
  if (c.req.param('action') !== 'me') return c.json({ error: t('Tidak ditemukan.') }, 404)
  const db = database(c.env)
  const [status, google] = await Promise.all([sessionStatus(c), db.authGoogleConfig()])
  return c.json({ ...status, ...(google ? { google: true } : {}) })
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
  if (!['register', 'login', 'password'].includes(action!)) return c.json({ error: t('Tidak ditemukan.') }, 404)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = action === 'password'
    ? await db.changePassword(token, input.currentPassword, input.newPassword)
    : action === 'register'
      ? await db.register(input.username, input.password, clientKey(c), input.setupCode)
      : await db.login(input.username, input.password, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  if ('token' in result) sessionCookie(c, result.token)
  else sessionCookie(c, '', true)
  return c.json('user' in result ? { user: result.user } : { success: true })
}
