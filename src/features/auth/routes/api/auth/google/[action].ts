import type { Handler } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { clientKey, sessionCookie } from '@/features/auth/http'
import { t } from '@/locale'

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
const safeNext = (value: string | undefined) => value && /^\/(?![/\\])[^\\\s]*$/.test(value) ? value : '/login'

export const GET: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  const db = database(c.env)
  const config = await db.authGoogleConfig()
  if (!config) return c.json({ error: t('Login Google tidak tersedia.') }, 404)
  const { id, secret } = config
  const action = c.req.param('action')
  if (action !== 'start' && action !== 'callback') return c.notFound()
  const redirect = new URL('/api/auth/google/callback', c.req.url).href
  const cookie = 'google_oauth_browser'
  const options = { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax' as const, path: '/api/auth/google', maxAge: 600 }
  if (action === 'start') {
    const browser = random()
    const verifier = random()
    const result = await db.authGoogleStart(browser, verifier, safeNext(c.req.query('next')), clientKey(c))
    if ('error' in result) return c.redirect('/login?google_error=1')
    setCookie(c, cookie, browser, options)
    const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state: result.state, code_challenge: challenge, code_challenge_method: 'S256' }).toString()
    return c.redirect(url.href)
  }
  const browser = getCookie(c, cookie) ?? ''
  setCookie(c, cookie, '', { ...options, maxAge: 0 })
  const flow = await db.authGoogleConsume(c.req.query('state') ?? '', browser)
  if ('error' in flow || c.req.query('error') || !c.req.query('code')) return c.redirect('/login?google_error=1')
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: id, client_secret: secret, code: c.req.query('code')!, code_verifier: flow.verifier, redirect_uri: redirect, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(15_000), redirect: 'manual',
    })
    if (!response.ok) throw new Error('Google token exchange failed')
    const token = await response.json<{ access_token?: unknown; token_type?: unknown }>()
    if (typeof token.access_token !== 'string' || !token.access_token || token.token_type?.toString().toLowerCase() !== 'bearer') throw new Error('Invalid Google token')
    const profile = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(15_000), redirect: 'manual' })
    if (!profile.ok) throw new Error('Google profile request failed')
    const user = await profile.json<{ sub?: unknown; email?: unknown; email_verified?: unknown; name?: unknown; picture?: unknown; hd?: unknown }>()
    if (user.email_verified !== true) throw new Error('Google email not verified')
    const result = await db.authGoogleLogin(user.sub, user.email, user.name, user.picture, user.hd)
    if ('error' in result) return c.redirect(result.code === 'registration_closed' ? '/login?google_error=registration_closed' : '/login?google_error=1')
    sessionCookie(c, result.token)
    return c.redirect(safeNext(flow.next))
  } catch {
    return c.redirect('/login?google_error=1')
  }
}
