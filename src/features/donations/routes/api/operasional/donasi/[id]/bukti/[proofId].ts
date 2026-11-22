import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { privateFileHeaders } from '@/features/donations/files'

// One donor proof, shown inline to an authorized member of staff. Each opening is logged by the Durable Object.
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const proofId = Number(c.req.param('proofId'))
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(proofId) || proofId <= 0) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const proof = await database(c.env).donationsOpenStaffProof(c.get('user').id, id, proofId)
  if ('error' in proof) return c.json({ error: proof.error }, proof.status)
  const object = await c.env.PRIVATE_FILES.get(proof.key)
  if (!object) return c.json({ error: 'Berkas tidak ditemukan di penyimpanan.' }, 404)
  return new Response(object.body, { headers: privateFileHeaders(proof.type, object.size) })
}
