import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { listingInput } from '@/features/donations/contract'

// One stored listing definition: read, save (the whole definition) and delete. The public key is minted once, so saving
// never breaks an embed that is already pasted somewhere.
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const listing = await database(c.env).donationsListing(c.get('user').id, id)
  if ('error' in listing) return c.json({ error: listing.error }, listing.status)
  return c.json({ listing })
}

export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = listingInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input daftar tidak valid.' }, 400)
  const listings = await database(c.env).donationsSaveListing(c.get('user').id, id, input, null)
  if ('error' in listings) return c.json({ error: listings.error }, listings.status)
  return c.json({ listings })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const listings = await database(c.env).donationsDeleteListing(c.get('user').id, id)
  if ('error' in listings) return c.json({ error: listings.error }, listings.status)
  return c.json({ listings })
}
