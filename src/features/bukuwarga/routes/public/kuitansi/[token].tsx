import type { Handler } from 'hono'
import { METHOD_LABEL, longDate, rupiah } from '@/features/bukuwarga/contract'
import { Head, PRIVATE_PAGE, Paper } from '@/features/bukuwarga/paper'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** A receipt behind its private link (SPEC 5.4), sent to the house by WhatsApp and printed by officers. */
export const GET: Handler<Env> = async (c) => {
  const r = await database(c.env).bukuwargaReceipt(c.req.param('token')!)
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  if (!r) return c.notFound()
  return c.render(<Paper size="A5">
    <Head community={r.community} />
    <h2>Kuitansi {r.number}</h2>
    {r.voided && <div class="void">DIBATALKAN<br /><small>{r.voidReason}</small></div>}
    <dl>
      <dt>Rumah</dt><dd>{r.house.number}, {r.house.headName}</dd>
      <dt>Tanggal</dt><dd>{longDate(r.date)}</dd>
      {r.transferDate && <><dt>Tanggal transfer</dt><dd>{longDate(r.transferDate)}</dd></>}
      <dt>Cara bayar</dt><dd>{METHOD_LABEL[r.method]}</dd>
      {r.note && <><dt>Catatan</dt><dd>{r.note}</dd></>}
    </dl>
    <table><tbody>
      {r.lines.map(line => <tr><td>{line.label}</td><td class="r">{rupiah(line.amount)}</td></tr>)}
      <tr class="total"><td>Total</td><td class="r">{rupiah(r.total)}</td></tr>
    </tbody></table>
    <p class="muted">Diterima oleh {r.recordedBy}.</p>
  </Paper>)
}
