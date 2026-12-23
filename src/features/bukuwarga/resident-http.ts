import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { HOUSE_COOKIE, type LinkPage } from './contract'

// Server-only helpers for the pages and routes residents use (SPEC 9).

const hash = async (token: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(byte => byte.toString(16).padStart(2, '0')).join('')

/** The hash of the house session in the cookie, or '' without one. The database keeps only the hash. */
export const houseSession = async (c: Context<Env>) => { const token = getCookie(c, HOUSE_COOKIE); return token ? hash(token) : '' }

/** A new session token: `hash` goes to the database, `save` puts the token in the cookie for 24 hours. */
export async function newHouseSession(c: Context<Env>) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return { hash: await hash(token), save: () => houseCookie(c, token, 86_400) }
}
export const houseCookie = (c: Context<Env>, token: string, maxAge: number) =>
  setCookie(c, HOUSE_COOKIE, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge })

// The link's page for at most 60 seconds, so a link shared in a group asks the Durable Object about once a minute.
let kept: { token: string; until: number; page: LinkPage } | null = null
/** Drops it after an officer's write through this same Worker instance. */
export const forgetKeptLink = () => { kept = null }
export async function linkPageOf(c: Context<Env>, token: string): Promise<LinkPage | null> {
  if (kept && kept.token === token && kept.until > Date.now()) return kept.page
  const page = await database(c.env).bukuwargaLinkPage(token)
  if (page) kept = { token, until: Date.now() + 60_000, page }
  return page
}
