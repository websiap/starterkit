import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { balance } from './book'
import { billedText, billingMessage, itemsText, monthName, rupiah, type Billing, type HouseDetail, type LinkSettings } from './contract'
import { arrears } from './ledger'
import { MONTH, TODAY, db, month, restored, withSql, world, type World } from './test-support'

const token = async (w: World) => (await w.ok<LinkSettings>('GET', '/link')).token
const codeOf = async (w: World, id: number) => (await w.ok<HouseDetail>('GET', `/houses/${id}`)).code!
/** Sends a house code like the page does; returns the status, the error, and the cookie. */
async function enter(link: string, code: string, address = '203.0.113.1') {
  const response = await call(`/api/bukuwarga/w/${link}/open`, { method: 'POST', body: { code }, headers: { 'CF-Connecting-IP': address } })
  return { status: response.status, error: (await response.json<{ error?: string }>()).error, cookie: response.headers.get('Set-Cookie')?.split(';')[0] ?? '', setCookie: response.headers.get('Set-Cookie') ?? '' }
}
const house = (link: string, cookie: string) => call(`/w/${link}/rumah`, { cookie })

describe('billing', () => {
  it('TC-23: lists what each house owes, with the right months and total in the message', async () => {
    const w = await world(), a = await w.house('A-01', { billedFrom: month(-2) }), b = await w.house('A-02', { billedFrom: MONTH, phone: '' })
    await w.dues()
    await w.pay(b.id, 50_000)
    const list = await w.ok<Billing>('GET', '/billing')
    const months = `Iuran bulanan ${monthName(month(-2))} sampai ${monthName(MONTH)}`
    expect(list.items).toMatchObject([{ id: a.id, total: 150_000, months, phone: '6281234567890', billedAt: null }])
    expect(list.items[0]!.total).toBe((await w.owes(a.id)).arrears)
    expect(billingMessage('{nama} {rumah}: {bulan} {total} {link} {lain}', { nama: 'Budi', rumah: 'A-01', bulan: months, total: rupiah(150_000), link: 'L', komunitas: 'K' })).toBe(`Budi A-01: ${months} Rp150.000 L {lain}`)
    await w.ok('POST', `/houses/${a.id}/billed`, {})
    expect((await w.ok<Billing>('GET', '/billing')).items[0]!.billedAt).toBe(TODAY)
    const viewer = await w.officer('pengawas')
    expect((await w.ok<Billing>('GET', '/billing', undefined, viewer.cookie)).items[0]).not.toHaveProperty('phone')
  })
  it('writes months and days in few words', () => {
    const item = (typeId: number | null, at: string | null, label: string) => ({ typeId, month: at, label, left: 1 })
    expect(itemsText([item(null, null, 'Tunggakan awal'), item(1, '2026-11', 'Iuran November 2026'), item(2, '2026-12', 'Sampah Desember 2026'), item(1, '2026-12', 'Iuran Desember 2026'), item(1, '2027-02', 'Iuran Februari 2027')]))
      .toBe('Tunggakan awal, Iuran November 2026 dan Desember 2026, Sampah Desember 2026, Iuran Februari 2027')
    expect(['2026-12-23', '2026-12-22', '2026-12-20', null].map(at => billedText(at, '2026-12-23'))).toEqual(['Ditagih hari ini', 'Ditagih kemarin', 'Ditagih 3 hari lalu', null])
  })
})

describe('the resident link', () => {
  it('TC-15: shows the cash and nothing about any house, and hides the cash when asked', async () => {
    const w = await world(), a = await w.house('A-01', { headName: 'Sukirman Hadi', billedFrom: month(-2) }), link = await token(w)
    await w.dues()
    await w.pay(a.id, 50_000)
    const open = async () => (await call(`/w/${link}`)).text()
    const page = await open()
    expect(page).toContain('Rp50.000')
    for (const secret of ['Sukirman', '6281234567890', 'A-01', '100.000', 'unggak', a.code!]) expect(page).not.toContain(secret)
    expect((await call(`/w/${link}`)).headers.get('X-Robots-Tag')).toContain('noindex')
    await w.ok('PUT', '/link', { showCash: false })
    expect(await open()).not.toContain('Rp50.000')
  })

  it('TC-16: a session reads its own house only, and ends with a new code or after 24 hours', async () => {
    const w = await world(), a = await w.house('A-01', { billedFrom: month(-1) }), b = await w.house('B-02'), link = await token(w)
    await w.dues()
    await w.pay(b.id, 20_000)
    const typed = (await codeOf(w, a.id)).toLowerCase(), session = await enter(link, ` ${typed.slice(0, 3)}-${typed.slice(3)} `)
    expect(session.status).toBe(200)
    expect(session.setCookie).toMatch(/HttpOnly/i)
    const page = await (await house(link, session.cookie)).text()
    expect(page).toContain('Rumah A-01')
    expect(page).toContain('Rp100.000')
    expect(page).not.toContain('B-02')
    expect(await withSql(sql => sql.exec<{ token_hash: string }>('SELECT token_hash FROM bukuwarga_house_sessions').one().token_hash)).not.toContain(session.cookie.split('=')[1])
    expect((await house(link, '')).status).toBe(302)
    await w.ok('POST', `/houses/${a.id}/code`, {})
    expect((await house(link, session.cookie)).status).toBe(302)
    // The page says why, and the dead cookie goes.
    const ended = await house(link, session.cookie)
    expect(ended.headers.get('Location')).toBe(`/w/${link}?kode=lagi`)
    expect(ended.headers.get('Set-Cookie')).toMatch(/Max-Age=0/)
    expect(await (await call(`/w/${link}?kode=lagi`)).text()).toContain('Sesi sudah berakhir')
    const again = await enter(link, await codeOf(w, a.id))
    await withSql(sql => sql.exec('UPDATE bukuwarga_house_sessions SET expires_at = ?', Date.now() - 1))
    expect((await house(link, again.cookie)).status).toBe(302)
    const last = await enter(link, await codeOf(w, a.id))
    expect((await house(link, last.cookie)).status).toBe(200)
    await call(`/api/bukuwarga/w/${link}/close`, { method: 'POST', body: {}, cookie: last.cookie })
    expect((await house(link, last.cookie)).status).toBe(302)
  })

  it('TC-17: limits wrong codes per address and for the link, and a replaced link stops at once', async () => {
    const w = await world(), a = await w.house('A-01'), code = await codeOf(w, a.id), link = await token(w)
    for (let i = 0; i < 10; i++) expect(await enter(link, 'SALAH1')).toMatchObject({ status: 400, error: 'Kode tidak cocok.' })
    expect(await enter(link, code)).toMatchObject({ status: 429, error: 'Terlalu banyak percobaan. Coba lagi nanti.' })
    const ok = await enter(link, code, '203.0.113.2')
    expect(ok.status).toBe(200)
    await withSql(sql => sql.exec("UPDATE bukuwarga_attempts SET attempts = 100 WHERE key = 'link'"))
    expect((await enter(link, code, '203.0.113.3')).status).toBe(429)
    await withSql(sql => sql.exec('UPDATE bukuwarga_attempts SET reset_at = 0'))
    expect((await enter(link, code)).status).toBe(200)
    expect(await db().bukuwargaLinkPage(link)).not.toBeNull()
    const next = await w.ok<LinkSettings>('POST', '/link/replace', {})
    expect(next.token).not.toBe(link)
    expect(await db().bukuwargaLinkPage(link)).toBeNull()
    expect((await house(link, ok.cookie)).status).toBe(302)
    expect(await enter(link, code)).toMatchObject({ status: 404, error: 'Tautan tidak ditemukan. Minta tautan terbaru kepada pengurus.' })
    const gone = await call(`/w/${link}`)
    expect(gone.status).toBe(404)
    expect(await gone.text()).toContain('Minta tautan terbaru kepada pengurus.')
    expect(JSON.stringify(await w.ok('GET', '/history'))).not.toContain(next.token)
  })

  it('reads the tables once for many visits', async () => {
    const w = await world(), link = await token(w)
    await w.api('POST', '/cash/opening', { date: TODAY, amount: 1_000, method: 'tunai' })
    await db().bukuwargaLinkPage(link)
    const rows = await runInDurableObject(db(), async (instance, state) => {
      const exec = state.storage.sql.exec; let statements = 0
      state.storage.sql.exec = ((...args: Parameters<typeof exec>) => { statements++; return exec.apply(state.storage.sql, args) }) as typeof exec
      try { await instance.bukuwargaLinkPage(link); return statements } finally { state.storage.sql.exec = exec }
    })
    // Only the timezone setting, to know the date.
    expect(rows).toBeLessThanOrEqual(1)
  })
})

it('a restored backup has the same balance and arrears, without sessions and attempts', async () => {
  const w = await world(), a = await w.house('A-01', { billedFrom: month(-3) }), link = await token(w)
  await w.dues()
  await w.ok('PUT', `/houses/${a.id}/dues`, { billedFrom: month(-3), opening: 75_000, note: '' })
  await w.pay(a.id, 125_000)
  await w.api('POST', '/cash/entries', { date: TODAY, amount: 30_000, categoryId: 5, method: 'tunai' })
  await enter(link, await codeOf(w, a.id)); await enter(link, 'SALAH1')
  const measure = (sql: SqlStorage) => ({ balance: balance(sql), arrears: [...arrears(sql, TODAY)], sessions: sql.exec('SELECT 1 FROM bukuwarga_house_sessions').toArray().length, attempts: sql.exec('SELECT 1 FROM bukuwarga_attempts').toArray().length })
  const before = await withSql(measure)
  expect(before).toMatchObject({ balance: 95_000, sessions: 1, attempts: 2 })
  const after = await restored(measure)
  expect(after).toEqual({ ...before, sessions: 0, attempts: 0 })
})
