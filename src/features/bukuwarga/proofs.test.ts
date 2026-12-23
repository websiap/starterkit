import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'
import { BAD_PHOTO, DUES_CHANGED, MAX_PHOTO, type EntryRow, type HouseDetail, type LinkSettings, type LineInput, type PaymentRow, type ProofRow, type Receipt } from './contract'
import { sweep } from './file-store'
import { receipt } from './payments'
import { MONTH, TODAY, db, month, restored, withSql, world, type World } from './test-support'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const stored = async () => (await env.PRIVATE_FILES.list()).objects.map(object => object.key)
// The bucket is not emptied between tests; the database is.
beforeEach(async () => { const keys = await stored(); if (keys.length) await env.PRIVATE_FILES.delete(keys) })
const photoForm = (bytes: Uint8Array<ArrayBuffer>, data?: unknown) => { const form = new FormData(); if (data) form.set('data', JSON.stringify(data)); form.set('photo', new File([bytes], 'x.svg', { type: 'image/svg+xml' })); return form }
const post = (path: string, form: FormData, cookie: string) => exports.default.fetch(new Request(`${ORIGIN}/api/bukuwarga${path}`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie } }))

/** A house that owes this month and the one before, signed in on the link. `send` sends a proof for `months`. */
async function resident(w: World, number = 'A-01') {
  const house = await w.house(number, { billedFrom: month(-1) }), type = (await w.owes(house.id)).types[0]?.id ?? await w.dues()
  const link = (await w.ok<LinkSettings>('GET', '/link')).token
  const code = (await w.ok<HouseDetail>('GET', `/houses/${house.id}`)).code
  const cookie = (await call(`/api/bukuwarga/w/${link}/open`, { method: 'POST', body: { code } })).headers.get('Set-Cookie')!.split(';')[0]!
  const send = async (months: string[], more: Record<string, unknown> = {}, bytes = PNG) => {
    const response = await post(`/w/${link}/proofs`, photoForm(bytes, { items: months.map(at => ({ typeId: type, month: at })), total: 50_000 * months.length, transferDate: TODAY, ...more }), cookie)
    return { status: response.status, data: await response.json<{ id: number; error?: string }>() }
  }
  return { house, type, link, cookie, send }
}
const payments = async (w: World, house: number) => (await w.ok<{ items: PaymentRow[] }>('GET', `/payments?house=${house}`)).items

describe('transfer proofs', () => {
  it('TC-12: approving records one payment, once, and not after the month was paid', async () => {
    const w = await world(), r = await resident(w)
    const first = await r.send([month(-1)]), second = await r.send([month(-1)])
    expect(first.status).toBe(201)
    expect((await w.ok<{ items: ProofRow[] }>('GET', '/proofs')).items).toHaveLength(2)
    await w.ok('POST', `/proofs/${first.data.id}/approve`, {})
    expect(await w.api('POST', `/proofs/${first.data.id}/approve`, {})).toMatchObject({ status: 409, data: { error: 'Bukti ini sudah diputuskan.' } })
    expect(await w.api('POST', `/proofs/${second.data.id}/approve`, {})).toMatchObject({ status: 409, data: { error: DUES_CHANGED } })
    expect(await payments(w, r.house.id)).toMatchObject([{ total: 50_000, method: 'transfer', date: TODAY }])
    // The treasurer puts the second one on this month instead.
    const lines: LineInput[] = [{ typeId: r.type, month: MONTH, amount: 50_000 }]
    await w.ok('POST', `/proofs/${second.data.id}/approve`, { lines })
    expect((await w.owes(r.house.id)).arrears).toBe(0)
    expect((await w.ok<{ items: ProofRow[] }>('GET', '/proofs/done')).items).toHaveLength(2)
    const page = await (await call(`/w/${r.link}/rumah`, { cookie: r.cookie })).text()
    expect(page).toContain('Disetujui')
  })

  it('TC-12: a transfer in a closed month is dated on approval, and the receipt names the transfer date', async () => {
    const w = await world(), r = await resident(w), date = `${month(-1)}-10`
    await withSql(sql => sql.exec("INSERT INTO bukuwarga_closings (month, balance, houses_paid, houses_charged, closed_by) VALUES (?, 0, 0, 0, ?)", month(-1), w.adminId))
    const sent = await r.send([month(-1)], { transferDate: date })
    const saved = await w.ok<{ token: string }>('POST', `/proofs/${sent.data.id}/approve`, {})
    expect(await withSql(sql => receipt(sql, saved.token)) as Receipt).toMatchObject({ date: TODAY, transferDate: date, method: 'transfer' })
  })

  it('TC-13: refuses a wrong file, a large one, a fourth waiting proof, and changed dues, and keeps no photo of them', async () => {
    const w = await world(), r = await resident(w)
    expect(await r.send([MONTH], {}, new TextEncoder().encode('<svg onload=alert(1)>'))).toMatchObject({ status: 415, data: { error: BAD_PHOTO } })
    const large = new Uint8Array(MAX_PHOTO + 1); large.set(PNG)
    expect(await r.send([MONTH], {}, large)).toMatchObject({ status: 413, data: { error: BAD_PHOTO } })
    expect(await r.send([MONTH], { transferDate: '2099-01-01' })).toMatchObject({ status: 400 })
    expect(await r.send([MONTH], { total: 40_000 })).toMatchObject({ status: 409, data: { error: DUES_CHANGED } })
    expect(await r.send([])).toMatchObject({ status: 400 })
    expect(await stored()).toEqual([])
    for (let i = 0; i < 3; i++) expect((await r.send([MONTH])).status).toBe(201)
    expect(await r.send([MONTH])).toMatchObject({ status: 409, data: { error: 'Masih ada 3 bukti yang menunggu diperiksa.' } })
    expect(await stored()).toHaveLength(3)
    expect(await w.api('DELETE', `/dues/types/${r.type}`)).toMatchObject({ status: 409, data: { error: 'Ada bukti transfer untuk iuran ini. Isi bulan akhirnya saja.' } })
    const page = async () => (await call(`/w/${r.link}/rumah`, { cookie: r.cookie })).text()
    const [waiting] = (await w.ok<{ items: ProofRow[] }>('GET', '/proofs')).items
    expect((await w.api('POST', `/proofs/${waiting!.id}/reject`, {})).status).toBe(400)
    await w.ok('POST', `/proofs/${waiting!.id}/reject`, { reason: 'Uang belum masuk' })
    expect(await page()).toContain('Uang belum masuk')
    expect((await r.send([MONTH])).status).toBe(201)
  })

  it('TC-14: a proof photo opens for its house, the admin, the ketua, and the bendahara only', async () => {
    const w = await world(), a = await resident(w), b = await resident(w, 'B-02'), sent = await a.send([MONTH])
    const { photo } = (await w.ok<{ items: ProofRow[] }>('GET', '/proofs')).items[0]!
    const own = (cookie: string) => call(`/api/bukuwarga/w/${a.link}/proofs/${sent.data.id}/photo`, { cookie })
    const response = await own(a.cookie)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect([(await own(b.cookie)).status, (await own('')).status]).toEqual([404, 404])
    const officer = async (cookie: string) => { const answer = await call(`/api/bukuwarga/files/${photo}`, { cookie }); await answer.arrayBuffer(); return answer.status }
    expect(await officer(w.admin)).toBe(200)
    for (const [role, status] of [['ketua', 200], ['bendahara', 200], ['sekretaris', 404], ['pengawas', 404], [null, 404]] as const) expect([role, await officer((await w.officer(role)).cookie)]).toEqual([role, status])
    expect(await officer('')).toBe(404)
    expect((await post(`/w/${a.link}/proofs`, photoForm(PNG, {}), '')).status).toBe(401)
  })
})

describe('photos', () => {
  it('replaces the photo of a cash entry, removes what nothing refers to, and survives a restore', async () => {
    const w = await world(), { items } = await w.ok<{ items: { id: number; direction: string; fixed: boolean }[] }>('GET', '/cash/categories')
    const { id } = await w.ok<{ id: number }>('POST', '/cash/entries', { date: TODAY, amount: 10_000, method: 'tunai', categoryId: items.find(row => row.direction === 'out' && !row.fixed)!.id })
    for (let i = 0; i < 2; i++) expect((await post(`/cash/entries/${id}/photo`, photoForm(PNG), w.admin)).status).toBe(201)
    await expect.poll(stored).toHaveLength(1)
    expect((await w.ok<{ items: EntryRow[] }>('GET', '/cash/entries')).items[0]!.photo).toBeTypeOf('number')
    expect(await restored(sql => sql.exec('SELECT key FROM bukuwarga_files').toArray())).toHaveLength(1)
    const house = await w.house('A-01')
    await w.dues()
    await w.pay(house.id, 50_000)
    const fromPayment = (await w.ok<{ items: EntryRow[] }>('GET', '/cash/entries')).items.find(row => row.fromPayment)!
    expect((await post(`/cash/entries/${fromPayment.id}/photo`, photoForm(PNG), w.admin)).status).toBe(409)
    // Two days later the day of the upload is looked through: the entry's photo stays, a lost one goes.
    const kept = await stored(), day = new Date().toISOString().slice(0, 10)
    await env.PRIVATE_FILES.put(`${day}/lost`, PNG)
    await sweep(env, Date.now() + 2 * 86_400_000)
    expect(await stored()).toEqual(kept)
    expect(await db().bukuwargaFilesUnknown(['nope', ...kept])).toEqual(['nope'])
  })
})
