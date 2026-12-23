import type { Handler } from 'hono'
import { LETTER_LABEL, METHOD_LABEL, STATE_LABEL, dayDate, dayName, longDate, rupiah, shortMonth } from '@/features/bukuwarga/contract'
import { ProofForm, ProofList } from '@/features/bukuwarga/proof-form'
import { PRIVATE_PAGE } from '@/features/bukuwarga/paper'
import { Resident } from '@/features/bukuwarga/resident'
import { houseCookie, houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** One house's own page, after its code (SPEC 9.2). */
export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token')!, session = await houseSession(c)
  const view = session ? await database(c.env).bukuwargaHouseView(token, session) : null
  for (const [name, value] of Object.entries(PRIVATE_PAGE)) c.header(name, value)
  if (!view) {
    // The code was replaced or a day has passed: forget the cookie, and say why the code is needed again.
    if (session) houseCookie(c, '', 0)
    return c.redirect(`/w/${encodeURIComponent(token)}${session ? '?kode=lagi' : ''}`)
  }
  const { community, dues, payments, letters, ronda } = view
  return c.render(<Resident community={community} title={`Rumah ${dues.number}`}>
    <section class="card">
      <h2>Tagihan</h2>
      <div class="big">{rupiah(dues.arrears)}</div>
      <p class="muted" style="margin:.1rem 0 .75rem">{dues.arrears ? 'Belum dibayar' : 'Tidak ada tunggakan. Terima kasih.'}</p>
      {dues.arrearsItems.map(item => <div class="row"><span>{item.label}</span><b>{rupiah(item.left)}</b></div>)}
    </section>
    <ProofList view={view} token={token} />
    <ProofForm view={view} token={token} />
    {dues.types.length > 0 && <section class="card"><h2>Iuran per bulan</h2>
      {dues.types.map(type => <><h3>{type.name}</h3><ul class="months">{type.cells.map(({ month, label, cell }) => <li class={month ? cell.state : `${cell.state} wide`}><b>{month ? shortMonth(month) : label}</b>{cell.state === 'sebagian' ? `Sisa ${rupiah(cell.left)}` : STATE_LABEL[cell.state]}</li>)}</ul></>)}
    </section>}
    <section class="card"><h2>Pembayaran</h2>
      {!payments.length && <p class="muted" style="margin:0">Belum ada pembayaran.</p>}
      {payments.map(row => <div class="row"><span>{longDate(row.date)}, {METHOD_LABEL[row.method].toLowerCase()}<br /><span class="muted">{row.summary}</span><br /><a href={`/kuitansi/${row.token}`}>Kuitansi {row.number}</a>{row.voided && <> <span class="tag">Dibatalkan</span></>}</span><b>{rupiah(row.total)}</b></div>)}
    </section>
    {ronda.length > 0 && <section class="card"><h2>Ronda</h2>
      {ronda.map(row => <div class="row"><span><b style="white-space:normal">{row.group}</b>, setiap {dayName(row.weekday)}<br /><span class="muted">{row.personName}. Berikutnya {dayDate(row.next)}.</span></span></div>)}
    </section>}
    <section class="card" id="surat"><h2>Surat pengantar</h2>
      {letters.map(row => <div class="row"><span>{row.purpose} <span class="tag">{LETTER_LABEL[row.status]}</span><br /><span class="muted">{row.residentName}, {longDate(row.at)}</span>{row.reason && <><br />Alasan: {row.reason}</>}{row.number && <><br /><a href={`/w/${token}/surat/${row.id}`}>Buka surat {row.number}</a></>}</span></div>)}
      <details open={!letters.length}><summary>Ajukan surat</summary><form data-api={`/api/bukuwarga/w/${token}/letters`}>
        <label for="residentName">Untuk siapa</label><input id="residentName" name="residentName" required maxlength={100} value={dues.headName} autocomplete="off" />
        <label for="purpose">Keperluan</label><input id="purpose" name="purpose" required maxlength={200} placeholder="Misalnya: membuat KTP baru" autocomplete="off" />
        <label for="details">Keterangan (boleh kosong)</label><textarea id="details" name="details" rows={3} maxlength={1000}></textarea>
        <p class="muted" style="margin:.5rem 0 0">NIK tidak disimpan di sini. Surat menyediakan baris kosong untuk diisi sendiri.</p>
        <p class="error" role="alert"></p>
        <p style="margin:.8rem 0 0"><button type="submit">Ajukan</button></p>
      </form></details>
    </section>
    <form data-api={`/api/bukuwarga/w/${token}/close`} data-next={`/w/${token}`}><a class="btn" style="background:#fff;color:#1c1917;border:1px solid #c9d2cc" href={`/w/${token}`}>Kabar warga</a> <button class="plain" type="submit">Keluar</button></form>
  </Resident>)
}
