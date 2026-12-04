import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isError } from '@/features/schoolpay/contract'
import { privateFileHeaders } from '@/features/schoolpay/files'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** The proof image or PDF of a request, for staff and the guardian who sent it; never cached. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const proof = await database(c.env).schoolpayRequestProof(userId(c), id)
  if (isError(proof)) return reply(c, proof)
  const object = await c.env.PRIVATE_FILES.get(proof.key)
  if (!object) return c.json({ error: 'Berkas bukti tidak ditemukan.' }, 404)
  return new Response(object.body, { headers: privateFileHeaders(proof.type, proof.size) })
}
