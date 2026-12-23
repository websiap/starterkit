import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { partText, rupiah } from '@/features/bimbel/contract'
import { rupiahInWords } from '@/features/bimbel/words'

// The private link of a receipt (`/k/:token`): read-only, without internal ids, not indexed, not cached.
const STYLE = `.k{max-width:34rem;margin:2rem auto;padding:1.5rem;border:1px solid #d4d4d8;border-radius:.75rem;font:16px/1.5 system-ui,sans-serif;color:#18181b;background:#fff}
.k h1{font-size:1.25rem;margin:0}.k .muted{color:#71717a;font-size:.875rem}.k dl{display:grid;grid-template-columns:9rem 1fr;gap:.35rem 1rem;margin:1.25rem 0}.k dt{color:#71717a}.k dd{margin:0}
.k ul{list-style:none;margin:1rem 0;padding:0;border-top:1px solid #e4e4e7}.k li{display:flex;justify-content:space-between;gap:1rem;padding:.5rem 0;border-bottom:1px solid #e4e4e7}.k li b{white-space:nowrap;font-weight:500}
.k .total{font-size:1.5rem;font-weight:700}.k .void{margin:1rem 0;padding:.75rem;border-radius:.5rem;background:#fee2e2;color:#991b1b;font-weight:600}.k hr{border:0;border-top:1px dashed #d4d4d8;margin:1rem 0}`

export const GET: Handler<Env> = async (c) => {
  const receipt = await database(c.env).bimbelReceiptPublic(c.req.param('token')!)
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  if (!receipt) return c.notFound()
  const date = new Date(`${receipt.paidOn}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return c.render(
    <main class="k">
      <style dangerouslySetInnerHTML={{ __html: STYLE }} />
      <h1>{receipt.businessName}</h1>
      <p class="muted">{receipt.branchName}</p>
      <hr />
      <p class="muted">Kwitansi {receipt.number}</p>
      {receipt.voided && <div class="void">Kwitansi ini telah dibatalkan.</div>}
      <dl>
        <dt>Siswa</dt><dd>{receipt.studentName}</dd>
        <dt>Diterima dari</dt><dd>{receipt.payerName}</dd>
        <dt>Tanggal</dt><dd>{date}</dd>
        <dt>Cara bayar</dt><dd>{receipt.method === 'tunai' ? 'Tunai' : 'Transfer'}</dd>
      </dl>
      <ul>
        {receipt.lines.map(line => <li><span>{line.description}{!receipt.voided && partText(line) && <><br /><span class="muted">{partText(line)}</span></>}</span><b>{rupiah(line.amount)}</b></li>)}
      </ul>
      <p><span class="total">{rupiah(receipt.amount)}</span><br /><span class="muted">{rupiahInWords(receipt.amount)}</span></p>
      {!receipt.voided && receipt.leftAfter > 0 && <p class="muted">Sisa tagihan setelah pembayaran ini: {rupiah(receipt.leftAfter)}</p>}
      <hr />
      <p class="muted">{receipt.footer}</p>
    </main>,
  )
}
