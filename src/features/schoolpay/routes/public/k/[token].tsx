import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { rupiah } from '@/features/schoolpay/contract'
import { rupiahInWords } from '@/features/schoolpay/words'

// The private link of a receipt (`/k/:token`), sent to the guardian by WhatsApp: read-only, without internal ids, not
// indexed, not cached.
const STYLE = `.k{max-width:36rem;margin:2rem auto;padding:1.5rem;border:1px solid #d6d3d1;border-radius:.75rem;font:15px/1.5 system-ui,sans-serif;color:#1c1917;background:#fff}
.k h1{font-size:1.2rem;margin:0}.k .muted{color:#78716c;font-size:.85rem}.k dl{display:grid;grid-template-columns:8rem 1fr;gap:.3rem 1rem;margin:1rem 0}.k dt{color:#78716c}.k dd{margin:0}
.k table{width:100%;border-collapse:collapse;margin:.75rem 0;font-size:.9rem}.k td,.k th{padding:.35rem 0;border-bottom:1px solid #e7e5e4;text-align:left}.k .r{text-align:right}
.k .total{font-size:1.4rem;font-weight:700}.k .void{margin:1rem 0;padding:.75rem;border-radius:.5rem;background:#fee2e2;color:#991b1b;font-weight:600}.k hr{border:0;border-top:1px dashed #d6d3d1;margin:1rem 0}`

const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export const GET: Handler<Env> = async (c) => {
  const r = await database(c.env).schoolpayReceiptPublic(c.req.param('token')!)
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  if (!r) return c.notFound()
  return c.render(
    <main class="k">
      <style dangerouslySetInnerHTML={{ __html: STYLE }} />
      <h1>{r.schoolName}</h1>
      {r.schoolAddress && <p class="muted">{r.schoolAddress}</p>}
      <hr />
      <p class="muted">Kuitansi {r.number}</p>
      {r.voided && <div class="void">Kuitansi ini telah dibatalkan.</div>}
      {r.demo && <div class="void">CONTOH: data fiktif dari uji coba aplikasi, bukan kuitansi yang sah.</div>}
      <dl>
        <dt>Siswa</dt><dd>{r.studentName} ({r.nis}){r.className ? ` · ${r.className}` : ''}</dd>
        <dt>Tanggal</dt><dd>{day(r.date)}</dd>
        <dt>Cara bayar</dt><dd>{r.methodName}</dd>
      </dl>
      <table>
        <thead><tr><th>Pembayaran</th><th class="r">Jumlah</th></tr></thead>
        <tbody>{r.lines.map(line => <tr><td>{line.amount < 0 ? 'Pemindahan lebih bayar · ' : ''}{line.typeName} {line.label}</td><td class="r">{rupiah(line.amount)}</td></tr>)}</tbody>
      </table>
      <p><span class="muted">Total</span><br /><span class="total">{rupiah(r.total)}</span><br /><span class="muted">{rupiahInWords(Math.abs(r.total))}</span></p>
      <hr />
      <p class="muted">{r.footer}</p>
    </main>,
  )
}
