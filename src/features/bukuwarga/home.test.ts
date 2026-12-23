import { env, exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'
import { addDays, weekdayOf, type AuditRow, type DuesType, type HomeData, type HouseDetail, type HouseDues, type LinkSettings } from './contract'
import { home } from './home'
import { MONTH, TODAY, db, month, restored, withSql, world } from './test-support'

it('leads the admin through the first run, up to the first payment', async () => {
  const w = await world(), at = () => w.ok<HomeData>('GET', '/home')
  expect((await at()).setup).toEqual({ community: 'open', opening: 'open', dues: 'open', houses: 'open' })
  expect((await call('/api/admin/settings/bukuwarga', { method: 'PUT', cookie: w.admin, body: { changes: { 'bukuwarga.name': 'RT 07 Cempaka', 'bukuwarga.timezone': 'Asia/Jakarta' } } })).status).toBe(200)
  expect((await w.api('POST', '/home', { step: 'lain' })).status).toBe(400)
  await w.ok('POST', '/home', { step: 'opening' })
  await w.ok('POST', '/dues/types', { name: 'Iuran', kind: 'monthly', startMonth: MONTH, amount: 50_000, vacantAmount: 0 })
  expect((await at()).setup).toEqual({ community: 'done', opening: 'skipped', dues: 'done', houses: 'open' })
  const house = await w.house('A-01')
  expect(await at()).toMatchObject({ setup: null, cash: { balance: 0 }, dues: { paid: 0, charged: 1, arrears: 50_000, late: 1 } })
  expect((await w.pay(house.id, 50_000)).status).toBe(201)
  expect(await at()).toMatchObject({ cash: { balance: 50_000, monthIn: 50_000, monthOut: 0 }, dues: { paid: 1, charged: 1, arrears: 0, late: 0 } })
})

it('shows each role the parts it may see, and restores with every table', async () => {
  const w = await world(), a = await w.house('A-01'), at = async (cookie: string) => w.ok<HomeData>('GET', '/home', undefined, cookie)
  await w.ok('POST', '/letters', { houseId: a.id, residentName: 'Sri', purpose: 'KTP' })
  await w.ok('POST', '/events', { title: 'Rapat', date: TODAY, repeat: 'none' })
  for (const by of [0, 1]) await w.ok('POST', '/ronda', { name: `Regu ${by}`, weekday: (weekdayOf(TODAY) + by) % 7, members: [{ houseId: a.id, personName: 'Hadi' }] })
  expect(await at(w.admin)).toMatchObject({ proofs: 0, letters: 1, events: [{ title: 'Rapat' }], ronda: [{ name: 'Regu 0', members: [{ personName: 'Hadi' }] }] })
  const seen = async (role: 'ketua' | 'bendahara' | 'sekretaris' | 'pengawas') => { const { proofs, letters, events, ronda, setup } = await at((await w.officer(role)).cookie); return [proofs, letters, events, ronda, setup].map(part => part !== null) }
  expect(await seen('ketua')).toEqual([true, true, true, true, false])
  expect(await seen('bendahara')).toEqual([true, false, true, true, false])
  expect(await seen('sekretaris')).toEqual([false, true, true, true, false])
  expect(await seen('pengawas')).toEqual([false, false, false, false, false])
  const before = await at(w.admin)
  expect(await restored(sql => home(sql, w.adminId))).toEqual(before)
})

it('TC-22: every action listed under History writes one row with what it was and became', async () => {
  const w = await world(), rows = async () => (await w.ok<{ items: AuditRow[] }>('GET', '/history?size=100')).items
  let known = 0
  /** Runs `act` and checks the one row it wrote. */
  const once = async (action: string, act: () => Promise<unknown>, before: RegExp, after: RegExp) => {
    await act()
    const items = await rows()
    expect([action, items.length - known]).toEqual([action, 1])
    expect(items[0]).toMatchObject({ action, by: expect.stringMatching(/./) })
    expect(items[0]!.before).toMatch(before)
    expect(items[0]!.after).toMatch(after)
    known = items.length
  }
  const { id: typeId } = await w.ok<DuesType>('POST', '/dues/types', { name: 'Iuran', kind: 'monthly', startMonth: MONTH, amount: 50_000, vacantAmount: 20_000 })
  const a = await w.house('A-01', { billedFrom: MONTH }), officer = await w.officer(null, 'budi')
  known = (await rows()).length
  await once('Peran diubah', () => w.ok('PUT', `/staff/${officer.id}`, { role: 'ketua' }), /./, /Ketua/)
  await once('Tarif diubah', () => w.ok('POST', `/dues/types/${typeId}/rates`, { from: month(1), amount: 60_000, vacantAmount: 0 }), /50\.000/, /60\.000/)
  await once('Tarif dihapus', () => w.ok('DELETE', `/dues/types/${typeId}/rates/${month(1)}`), /60\.000/, /^$/)
  await once('Keringanan diberikan', () => w.ok('POST', `/houses/${a.id}/exemptions`, { typeId, from: month(2), to: month(2), amount: 0, reason: 'Sakit' }), /^$/, /Sakit/)
  const { exemptions } = await w.ok<HouseDues>('GET', `/houses/${a.id}/dues`)
  await once('Keringanan diubah', () => w.ok('PUT', `/houses/${a.id}/exemptions/${exemptions[0]!.id}`, { typeId, from: month(2), to: month(2), amount: 10_000, reason: 'Janda' }), /Sakit/, /Janda/)
  await once('Keringanan dihapus', () => w.ok('DELETE', `/houses/${a.id}/exemptions/${exemptions[0]!.id}`), /Janda/, /^$/)
  await once('Mulai ditagih diubah', () => w.ok('PUT', `/houses/${a.id}/dues`, { billedFrom: month(-1), opening: 0, note: '' }), /./, /./)
  await once('Tunggakan awal diubah', () => w.ok('PUT', `/houses/${a.id}/dues`, { billedFrom: month(-1), opening: 75_000, note: '' }), /Rp0/, /75\.000/)
  const { number, rt, headName, phone, residents } = await w.ok<HouseDetail>('GET', `/houses/${a.id}`), house = { number, rt, headName, phone, residents }
  await once('Status rumah diubah', () => w.ok('PUT', `/houses/${a.id}`, { ...house, status: 'kosong' }), /dihuni/, /kosong/)
  await w.ok('PUT', `/houses/${a.id}`, { ...house, status: 'dihuni' }); known++
  await once('Rumah diarsipkan', () => w.ok('POST', `/houses/${a.id}/archive`, { archived: true }), /Aktif/, /./)
  await once('Rumah dipulihkan', () => w.ok('POST', `/houses/${a.id}/archive`, { archived: false }), /./, /Aktif/)
  const old = (await w.ok<HouseDetail>('GET', `/houses/${a.id}`)).code!
  await once('Kode rumah diganti', () => w.ok('POST', `/houses/${a.id}/code`, {}), /^$/, /^$/)
  await once('Link warga diganti', () => w.ok('POST', '/link/replace', {}), /^$/, /^$/)
  const paid = await w.pay(a.id, 10_000)
  await once('Pembayaran dibatalkan', () => w.ok('POST', `/payments/${paid.data.id}/void`, { reason: 'Salah rumah' }), /10\.000/, /Salah rumah/)
  const { items: categories } = await w.ok<{ items: { id: number; direction: string; fixed: boolean }[] }>('GET', '/cash/categories')
  const entry = await w.ok<{ id: number }>('POST', '/cash/entries', { date: TODAY, amount: 5_000, method: 'tunai', categoryId: categories.find(row => row.direction === 'out' && !row.fixed)!.id })
  await once('Catatan kas dibatalkan', () => w.ok('POST', `/cash/entries/${entry.id}/void`, { reason: 'Keliru' }), /5\.000/, /Keliru/)
  // A book that began last month, so that month can be closed. The entry above is voided, so the balance may come before it.
  await w.ok('POST', '/cash/opening', { date: `${month(-1)}-01`, amount: 100_000, method: 'tunai' })
  await once('Bulan ditutup', () => w.ok('POST', `/reports/${month(-1)}/close`, {}), /^$/, /100\.000/)
  await once('Bulan dibuka lagi', () => w.ok('POST', `/reports/${month(-1)}/reopen`, { reason: 'Ada yang tertinggal' }), /100\.000/, /tertinggal/)
  const letter = async () => (await w.ok<{ id: number }>('POST', '/letters', { houseId: a.id, residentName: 'Sri', purpose: 'KTP' })).id
  const [first, second] = [await letter(), await letter()]
  await once('Surat disetujui', () => w.ok('POST', `/letters/${first}/approve`, {}), /Diajukan/, /001/)
  await once('Surat ditolak', () => w.ok('POST', `/letters/${second}/reject`, { reason: 'Kurang lengkap' }), /Diajukan/, /Kurang lengkap/)
  const { token } = await w.ok<LinkSettings>('GET', '/link'), code = (await w.ok<HouseDetail>('GET', `/houses/${a.id}`)).code!
  const cookie = (await call(`/api/bukuwarga/w/${token}/open`, { method: 'POST', body: { code } })).headers.get('Set-Cookie')!.split(';')[0]!
  const proof = async () => {
    const form = new FormData()
    form.set('data', JSON.stringify({ items: [{ typeId, month: MONTH }], total: 50_000, transferDate: TODAY }))
    form.set('photo', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'x.jpg'))
    const sent = await exports.default.fetch(new Request(`${ORIGIN}/api/bukuwarga/w/${token}/proofs`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie } }))
    return (await sent.json<{ id: number }>()).id
  }
  const [one, two] = [await proof(), await proof()]
  await once('Bukti transfer ditolak', () => w.ok('POST', `/proofs/${one}/reject`, { reason: 'Belum masuk' }), /Menunggu/, /Belum masuk/)
  await once('Bukti transfer disetujui', () => w.ok('POST', `/proofs/${two}/approve`, {}), /Menunggu/, /50\.000/)
  const text = JSON.stringify(await rows())
  for (const secret of [old, code, token]) expect(text).not.toContain(secret)
  expect(await db().bukuwargaMe(w.adminId)).toMatchObject({ role: 'admin' })
  await env.PRIVATE_FILES.delete((await env.PRIVATE_FILES.list()).objects.map(object => object.key))
  expect(await withSql(sql => sql.exec("SELECT 1 FROM bukuwarga_events WHERE date > ?", addDays(TODAY, 1)).toArray())).toEqual([])
})
