import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { verificationDetails } from '@/features/donations/contract'

// The signed-in member's identity verification (needed before a fundraiser's payout).
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsMyVerification(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ verification: result })
}

/** Saves the typed fields of a draft or rejected verification. */
export const PUT: Handler<Env> = async (c) => {
  const details = verificationDetails(await jsonInput(c))
  if (!details) return c.json({ error: 'Isian terlalu panjang atau tidak valid.' }, 400)
  const result = await database(c.env).donationsSaveMyVerification(c.get('user').id, details)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ verification: result })
}
