import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { Receipt } from '@/features/donations/public/Receipt'
import { denyFraming } from '@/features/donations/embed-headers'
import { setPageHead } from '@/project/page-head'

// The public receipt assertion (DESIGN §6): the target of the printable receipt's QR. Minimal on purpose — id,
// status, amount, campaign — and never donor contact data. Its heading and closing note come from the receipt
// settings. Not cached: the status it asserts can change.
const INVOICE_TEST = /^DJ-[0-9A-Z]{12}$/

export const GET: Handler<Env> = async (c) => {
  const invoice = c.req.param('invoice')!
  if (!INVOICE_TEST.test(invoice)) return c.notFound()
  const view = await database(c.env).donationsReceiptView(invoice)
  if (!view) return c.notFound()
  denyFraming(c)
  // An invoice or a receipt is somebody's own page: never indexed, never previewed.
  setPageHead(c, { noindex: true })
  c.header('Cache-Control', 'no-store')
  return c.render(<Receipt assertion={view.assertion} receipt={view.receipt} />)
}
