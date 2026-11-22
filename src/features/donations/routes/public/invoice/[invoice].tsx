import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { InvoiceShell } from '@/features/donations/public/InvoicePage'
import { denyFraming } from '@/features/donations/embed-headers'
import { setPageHead } from '@/project/page-head'

// The private invoice page (DESIGN §6). The address carries only the outward invoice id, which opens nothing by
// itself; the shell renders and the client entry exchanges the URL fragment's capability token for the
// invoice-scoped cookie. Private headers: never cached, never indexed, never leaked by referrer.
const INVOICE_TEST = /^DJ-[0-9A-Z]{12}$/

export const GET: Handler<Env> = async (c) => {
  const invoice = c.req.param('invoice')!
  if (!INVOICE_TEST.test(invoice)) return c.notFound()
  // An unknown invoice is a 404 like any missing page; an existing one renders the shell, and the client entry
  // decides what the visitor may see.
  if (!await database(c.env).donationsReceiptAssertion(invoice)) return c.notFound()
  c.header('Cache-Control', 'private, no-store')
  denyFraming(c)
  // An invoice or a receipt is somebody's own page: never indexed, never previewed.
  setPageHead(c, { noindex: true })
  c.header('X-Robots-Tag', 'noindex')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Content-Type-Options', 'nosniff')
  return c.render(<InvoiceShell invoice={invoice} />)
}
