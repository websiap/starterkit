import type { Handler } from 'hono'
import { isError, monthName, rupiah } from '@/features/bukuwarga/contract'
import { officerId } from '@/features/bukuwarga/http'
import { Head, PRIVATE_PAGE, Paper } from '@/features/bukuwarga/paper'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The monthly report on paper, for a signed-in officer (SPEC 6). */
export const GET: Handler<Env> = async (c) => {
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  const r = await database(c.env).bukuwargaReport(await officerId(c), c.req.param('month')!)
  if (isError(r)) return c.notFound()
  const rows = (title: string, items: typeof r.income, total: number) => <><h2>{title}</h2><table><tbody>
    {items.map(row => <tr><td>{row.name}</td><td class="r">{rupiah(row.amount)}</td></tr>)}
    <tr class="total"><td>Jumlah {title.toLowerCase()}</td><td class="r">{rupiah(total)}</td></tr></tbody></table></>
  return c.render(<Paper size="A4">
    <Head community={r.community} />
    <h2>Laporan kas {monthName(r.month)}</h2>
    <table><tbody><tr><td>Saldo awal</td><td class="r">{rupiah(r.opening)}</td></tr></tbody></table>
    {rows('Pemasukan', r.income, r.totalIn)}
    {rows('Pengeluaran', r.expense, r.totalOut)}
    <table style="margin-top:1.25rem"><tbody><tr class="total"><td>Saldo akhir</td><td class="r">{rupiah(r.closing)}</td></tr></tbody></table>
    {r.houses.charged > 0 && <p>Iuran bulan ini: {r.houses.paid} dari {r.houses.charged} rumah sudah lunas.</p>}
    {!r.closed && <p class="muted">Bulan ini belum ditutup. Angka masih bisa berubah.</p>}
  </Paper>)
}
