import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer } from '@/features/kios/http'
import { parseProfile } from '@/features/kios/profile'

/** The profile and theme for /admin/tampilan. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosGetProfile())

/** Saves the profile and theme: `{ name, about, avatarKey, bannerKey, social: { [kind]: url }, theme }`. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseProfile(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 422)
  return answer(c, await database(c.env).kiosSaveProfile(input.value), (c) => c.json({ error: 'Profil tidak ditemukan.' }, 404))
}
