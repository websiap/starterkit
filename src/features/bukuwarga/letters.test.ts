import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'
import { LETTER_DECIDED, WRONG_NIGHT, addDays, weekdayOf, type HouseDetail, type LetterRow, type LinkSettings, type RondaGroup, type RondaNight, type RondaRecap } from './contract'
import { TODAY, restored, withSql, world, type World } from './test-support'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
const sign = (cookie: string) => { const form = new FormData(); form.set('photo', new File([PNG], 'ttd.png')); return exports.default.fetch(new Request(`${ORIGIN}/api/bukuwarga/signature`, { method: 'POST', body: form, headers: { Origin: ORIGIN, Cookie: cookie } })) }
/** A house signed in on the link; `ask` sends a letter request. */
async function resident(w: World, number: string) {
  const house = await w.house(number), { token } = await w.ok<LinkSettings>('GET', '/link'), { code } = await w.ok<HouseDetail>('GET', `/houses/${house.id}`)
  const cookie = (await call(`/api/bukuwarga/w/${token}/open`, { method: 'POST', body: { code } })).headers.get('Set-Cookie')!.split(';')[0]!
  const ask = async (more = {}) => { const r = await call(`/api/bukuwarga/w/${token}/letters`, { method: 'POST', cookie, body: { residentName: 'Sri', purpose: 'Membuat KTP', ...more } }); return { status: r.status, data: await r.json<{ id: number; error?: string }>() } }
  return { id: house.id, token, cookie, ask }
}
const year = TODAY.slice(0, 4)

describe('cover letters', () => {
  it('TC-19: only the ketua or admin approves, numbers do not repeat, and a decided letter stays', async () => {
    const w = await world(), r = await resident(w, 'A-01'), ketua = await w.officer('ketua'), clerk = await w.officer('sekretaris')
    const first = (await r.ask()).data.id, second = await w.ok<{ id: number }>('POST', '/letters', { houseId: r.id, residentName: 'Budi', purpose: 'Menikah' }, clerk.cookie)
    expect((await w.api('POST', `/letters/${first}/approve`, {}, clerk.cookie)).status).toBe(403)
    expect(await w.ok('POST', `/letters/${first}/approve`, {}, ketua.cookie)).toMatchObject({ number: `001/SP/${year}` })
    expect(await w.api('POST', `/letters/${first}/approve`, {})).toMatchObject({ status: 409, data: { error: LETTER_DECIDED } })
    expect(await w.api('POST', `/letters/${first}/reject`, { reason: 'x' })).toMatchObject({ status: 409, data: { error: LETTER_DECIDED } })
    expect((await w.api('POST', `/letters/${second.id}/reject`, { reason: '' })).status).toBe(400)
    await w.ok('POST', `/letters/${second.id}/reject`, { reason: 'Data belum lengkap' })
    // The counter restarted by hand still does not give the first number again.
    await withSql(sql => sql.exec("UPDATE bukuwarga_counters SET last = 0 WHERE scope = 'letter'"))
    const third = (await r.ask()).data.id
    expect(await w.ok('POST', `/letters/${third}/approve`, {})).toMatchObject({ number: `002/SP/${year}` })
    expect((await w.ok<{ items: LetterRow[] }>('GET', '/letters')).items.map(row => row.status)).toEqual(['disetujui', 'ditolak', 'disetujui'])
    expect((await w.ok<{ items: { action: string; before: string; after: string }[] }>('GET', '/history')).items.filter(row => row.action.startsWith('Surat'))).toHaveLength(3)
  })

  it('TC-19: refuses a fourth open request of a house', async () => {
    const w = await world(), a = await resident(w, 'A-01'), b = await resident(w, 'B-02')
    for (let i = 0; i < 3; i++) expect((await a.ask()).status).toBe(201)
    expect(await a.ask()).toMatchObject({ status: 409, data: { error: 'Masih ada 3 pengajuan yang menunggu.' } })
    expect((await b.ask()).status).toBe(201)
    expect((await b.ask({ purpose: ' ' })).status).toBe(400)
    expect((await call(`/api/bukuwarga/w/${a.token}/letters`, { method: 'POST', body: { residentName: 'x', purpose: 'y' } })).status).toBe(401)
  })

  it('prints an approved letter for its house and the officers only, as it was approved', async () => {
    const w = await world(), a = await resident(w, 'A-01'), b = await resident(w, 'B-02'), clerk = await w.officer('sekretaris'), treasurer = await w.officer('bendahara')
    const id = (await a.ask({ details: 'Untuk <b>kelurahan</b>' })).data.id, own = (cookie: string, rest = '') => call(`/w/${a.token}/surat/${id}${rest}`, { cookie })
    expect((await own(a.cookie)).status).toBe(404)
    expect((await sign(clerk.cookie)).status).toBe(403)
    expect((await sign(w.admin)).status).toBe(201)
    await w.ok('POST', `/letters/${id}/approve`, {})
    const page = await (await own(a.cookie)).text()
    expect(page).toContain(`001/SP/${year}`)
    expect(page).toContain('&lt;b&gt;kelurahan')
    const image = (cookie: string) => call(`/api/bukuwarga/w/${a.token}/letters/${id}/signature`, { cookie })
    expect(new Uint8Array(await (await image(a.cookie)).arrayBuffer())).toEqual(PNG)
    expect([(await own(b.cookie)).status, (await own('')).status, (await image(b.cookie)).status]).toEqual([404, 404, 404])
    expect((await call(`/cetak/surat/${id}`, { cookie: clerk.cookie })).status).toBe(200)
    expect([(await call(`/cetak/surat/${id}`, { cookie: treasurer.cookie })).status, (await call(`/cetak/surat/${id}`)).status]).toEqual([404, 404])
    // Later changes of the house or the community leave the paper as it was.
    const house = await w.ok<HouseDetail>('GET', `/houses/${a.id}`)
    await w.ok('PUT', `/houses/${a.id}`, { number: 'Z-99', rt: '01', headName: house.headName, phone: house.phone, status: house.status, residents: [] })
    await call('/api/admin/settings/bukuwarga', { method: 'PUT', cookie: w.admin, body: { changes: { 'bukuwarga.name': 'RT Baru' } } })
    expect((await (await own(a.cookie)).text()).split('<main')[1]).toBe(page.split('<main')[1])
    // The letter keeps its signature when it is taken away, and its file.
    await w.ok('POST', '/signature/remove', {})
    expect((await image(a.cookie)).status).toBe(200)
    const key = await withSql(sql => sql.exec<{ key: string }>('SELECT key FROM bukuwarga_files').one().key)
    expect(await env.PRIVATE_FILES.head(key)).not.toBeNull()
    expect(await restored(sql => sql.exec('SELECT number FROM bukuwarga_letters').toArray())).toHaveLength(1)
  })
})

describe('ronda', () => {
  it('TC-20: takes attendance on the right nights only, one status per member', async () => {
    const w = await world(), a = await w.house('A-01'), b = await w.house('B-02'), weekday = weekdayOf(TODAY)
    const members = [{ houseId: a.id, personName: 'Hadi' }, { houseId: b.id, personName: 'Budi' }]
    const { id } = await w.ok<{ id: number }>('POST', '/ronda', { name: 'Regu Mawar', weekday, members })
    const group = async () => (await w.ok<{ groups: RondaGroup[] }>('GET', '/ronda')).groups[0]!
    const [hadi, budi] = (await group()).members
    expect(await group()).toMatchObject({ next: TODAY, members })
    const attend = (date: string, items: unknown[]) => w.api('PUT', `/ronda/${id}/attendance`, { date, items })
    for (const date of [addDays(TODAY, -1), addDays(TODAY, 7)]) expect(await attend(date, [{ memberId: hadi!.id, status: 'hadir' }])).toMatchObject({ status: 400, data: { error: WRONG_NIGHT } })
    expect((await attend(TODAY, [{ memberId: 999, status: 'hadir' }])).status).toBe(404)
    expect((await attend(TODAY, [{ memberId: hadi!.id, status: 'toString' }])).status).toBe(400)
    expect((await attend(TODAY, [{ memberId: hadi!.id, status: 'hadir' }, { memberId: budi!.id, status: 'izin', note: 'Sakit' }])).status).toBe(200)
    expect((await attend(TODAY, [{ memberId: hadi!.id, status: 'alpa' }])).status).toBe(200)
    expect((await w.ok<{ items: RondaNight[] }>('GET', `/ronda/${id}/attendance?date=${TODAY}`)).items).toEqual([{ memberId: hadi!.id, status: 'alpa', note: '' }, { memberId: budi!.id, status: 'izin', note: 'Sakit' }])
    await attend(addDays(TODAY, -7), [{ memberId: hadi!.id, status: 'hadir' }])
    const recap = async () => (await w.ok<{ items: RondaRecap[] }>('GET', `/ronda/recap?from=${addDays(TODAY, -30)}&to=${TODAY}`)).items
    const expected = [{ houseNumber: 'A-01', hadir: 1, izin: 0, alpa: 1 }, { houseNumber: 'B-02', hadir: 0, izin: 1, alpa: 0 }]
    expect(await recap()).toMatchObject(expected)
    // Leaving the group, and deleting it, keep the nights that were stood.
    await w.ok('PUT', `/ronda/${id}`, { name: 'Regu Mawar', weekday, members: [{ id: hadi!.id, houseId: a.id, personName: 'Hadi S' }] })
    expect((await group()).members).toMatchObject([{ id: hadi!.id, personName: 'Hadi S' }])
    await w.ok('DELETE', `/ronda/${id}`)
    expect((await w.ok<{ groups: RondaGroup[] }>('GET', '/ronda')).groups).toEqual([])
    expect(await recap()).toMatchObject(expected)
    expect(await restored(sql => sql.exec('SELECT * FROM bukuwarga_ronda_attendance').toArray())).toHaveLength(3)
  })

  it('shows a house its own nights only', async () => {
    const w = await world(), r = await resident(w, 'A-01'), b = await w.house('B-02', { headName: 'Rahasia' })
    await w.ok('POST', '/ronda', { name: 'Regu Melati', weekday: 3, members: [{ houseId: r.id, personName: 'Hadi' }, { houseId: b.id, personName: 'Rahasia' }] })
    const page = await (await call(`/w/${r.token}/rumah`, { cookie: r.cookie })).text()
    expect(page).toContain('Regu Melati')
    expect(page).not.toContain('Rahasia')
  })
})
