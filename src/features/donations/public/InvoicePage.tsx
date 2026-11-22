import { Script } from 'vite-ssr-components/hono'
import { PublicLayout } from '@/public/layout'

/**
 * The private invoice page at /invoice/<invoice> (DESIGN §6, the prototype's pub-invoice.html). The server renders
 * only the shell: whether the visitor may open the invoice is decided by the exchanged cookie, the donor's own
 * session or the URL fragment the client exchanges — never by the predictable invoice id in the address, and the
 * id alone opens nothing. The client entry public/invoice.ts renders every state from the view API, which answers
 * 404 to anyone without access. The route sets the private headers (no-store, noindex, no-referrer).
 */
export function InvoiceShell({ invoice }: { invoice: string }) {
  return <PublicLayout><main class="invoice-page">
    <div class="invoice-root" id="invoice-root">
      <noscript>Aktifkan JavaScript untuk membuka halaman invoice ini.</noscript>
    </div>
    {/* `<` is escaped so a value can never close the tag. */}
    <script id="invoice-config" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ invoice }).replace(/</g, '\\u003c') }} />
    <Script src="/src/features/donations/public/invoice.ts" />
  </main></PublicLayout>
}
