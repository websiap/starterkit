import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { profileInput } from '@/features/donations/contract'

// The signed-in person's own profile.
export const GET: Handler<Env> = async (c) => {
  const profile = await database(c.env).donationsMyProfile(c.get('user').id)
  if (profile && 'error' in profile) return c.json({ error: profile.error }, profile.status)
  return c.json({ profile })
}

export const PUT: Handler<Env> = async (c) => {
  const input = profileInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama (maks. 120 karakter); email harus valid bila diisi.' }, 400)
  const profile = await database(c.env).donationsSaveMyProfile(c.get('user').id, input)
  if ('error' in profile) return c.json({ error: profile.error }, profile.status)
  return c.json({ profile })
}
