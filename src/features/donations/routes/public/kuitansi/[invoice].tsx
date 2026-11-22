import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { Receipt } from '@/features/donations/public/Receipt'

// The public receipt assertion (DESIGN §6): the target of the printable receipt's QR. Minimal on purpose — id,
// status, amount, campaign — and never donor contact data. Not cached: the status it asserts can change.
const INVOICE_TEST = /^DJ-[0-9A-Z]{12}$/

export const GET: Handler<Env> = async (c) => {
  const invoice = c.req.param('invoice')!
  if (!INVOICE_TEST.test(invoice)) return c.notFound()
  const assertion = await database(c.env).donationsReceiptAssertion(invoice)
  if (!assertion) return c.notFound()
  c.header('Cache-Control', 'no-store')
  return c.render(<Receipt assertion={assertion} />)
}
