import type { Handler } from 'hono'
import { LINK_GONE, REPEAT_LABEL, dayDate, longDate, monthName, rupiah, type CashMonth } from '@/features/bukuwarga/contract'
import { PRIVATE_PAGE } from '@/features/bukuwarga/paper'
import { Resident, Rich } from '@/features/bukuwarga/resident'
import { houseSession, linkPageOf } from '@/features/bukuwarga/resident-http'
import type { Env } from '@/server/types'

const rows = (cash: CashMonth) => <>
  <div class="row"><span>Saldo awal</span><b>{rupiah(cash.opening)}</b></div>
  {cash.income.map(row => <div class="row"><span>{row.name}</span><b>{rupiah(row.amount)}</b></div>)}
  {cash.expense.map(row => <div class="row"><span>{row.name}</span><b>{rupiah(-row.amount)}</b></div>)}
  <div class="row"><b>Saldo akhir</b><b>{rupiah(cash.closing)}</b></div>
</>

/** What everyone with the link sees (SPEC 9.1). Never a name, a phone number, or who owes. */
export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token')!, page = await linkPageOf(c, token)
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  if (!page) { c.status(404); return c.render(<main style="max-width:32rem;margin:20vh auto;padding:1rem;text-align:center;font:16px/1.5 system-ui,sans-serif"><p>{LINK_GONE}</p></main>) }
  const { community, cash, events, announcements } = page
  const ended = c.req.query('kode') === 'lagi'
  return c.render(<Resident community={community}>
    {cash && <section class="card">
      <h2>Kas {monthName(cash.current.month)}</h2>
      <div class="big">{rupiah(cash.current.closing)}</div>
      <p class="muted" style="margin:.1rem 0 .75rem">Saldo sekarang</p>
      <div class="row"><span>Masuk</span><b>{rupiah(cash.current.totalIn)}</b></div>
      <div class="row"><span>Keluar</span><b>{rupiah(cash.current.totalOut)}</b></div>
      <details><summary>Rincian bulan ini</summary>{rows(cash.current)}</details>
      {cash.last && <details><summary>Rincian {monthName(cash.last.month)}</summary>{rows(cash.last)}</details>}
    </section>}
    {announcements.length > 0 && <section class="card"><h2>Pengumuman</h2>
      {announcements.map((row, i) => <details open={i === 0}><summary>{row.title} <span class="muted" style="font-weight:400">{longDate(row.at)}</span></summary><div style="padding:.4rem 0 .8rem"><Rich text={row.body} /></div></details>)}
    </section>}
    {events.length > 0 && <section class="card"><h2>Kegiatan</h2>
      {events.map(row => <div class="row"><span><b style="white-space:normal">{row.title}</b><br />{dayDate(row.next)}{row.time && `, pukul ${row.time.replace(':', '.')}`}{(row.place || row.repeat !== 'none') && <><br /><span class="muted">{[row.place, row.repeat !== 'none' && REPEAT_LABEL[row.repeat]].filter(Boolean).join(' · ')}</span></>}</span></div>)}
    </section>}
    <section class="card">
      <h2>Iuran rumah Anda</h2>
      {await houseSession(c) ? <p style="margin:0 0 1rem"><a class="btn" href={`/w/${token}/rumah`}>Buka halaman rumah</a></p> : <p class="muted" style="margin:0">Masukkan kode rumah untuk melihat iuran, kuitansi, dan surat. Kode dikirim oleh pengurus.</p>}
      <form data-api={`/api/bukuwarga/w/${token}/open`} data-next={`/w/${token}/rumah`}>
        <label for="code">Kode rumah</label>
        <input class="code" id="code" name="code" required maxlength={12} autocomplete="off" autocapitalize="characters" spellcheck={false} />
        <p class="error" role="alert">{ended ? 'Sesi sudah berakhir. Masukkan kode rumah lagi.' : ''}</p>
        <p style="margin:.8rem 0 0"><button type="submit">Buka</button></p>
      </form>
    </section>
  </Resident>)
}
