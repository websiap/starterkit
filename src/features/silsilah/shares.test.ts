import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AccessRow, PersonWrite, Share } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin: string
let editor: string
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  editor = await accountSession(admin, 'editor')
  const accounts = (await (await call('/api/silsilah/access', { cookie: admin })).json<{ accounts: AccessRow[] }>()).accounts
  await call(`/api/silsilah/access/${accounts.find((row) => row.username === 'editor')!.userId}`, { method: 'PATCH', cookie: admin, body: { canEdit: true } })
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const person = async (body: Record<string, unknown>, relations?: unknown[]) => (await (await send(admin, 'POST', '/people', { ...body, relations })).json<PersonWrite>()).person
const share = async (days = 7, showLiving = true) => (await (await send(admin, 'POST', '/shares', { label: 'Arisan', days, showLiving })).json<{ share: Share; path: string }>())
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const page = (path: string) => call(path, { method: 'GET' })

async function family() {
  const dad = await person({ displayName: 'Budi Santoso', birthDate: '1960-01-01', deathDate: '2020-05-05', city: 'Solo', notes: 'catatan rahasia' })
  const mum = await person({ displayName: 'Siti Aminah', birthDate: '1962-02-02', city: 'Kudus', notes: 'rahasia lain' }, [{ ofPersonId: dad.id, role: 'wife' }])
  const kid = await person({ displayName: 'Andi <b>Santoso</b>', birthDate: '1990-03-03', addressLine: 'Jl. Mawar 7' }, [{ ofPersonId: dad.id, role: 'son' }, { ofPersonId: mum.id, role: 'son' }])
  const sibling = await person({ displayName: 'Sari Santoso' }, [{ ofPersonId: dad.id, role: 'daughter' }])
  return { dad, mum, kid, sibling }
}

describe('managing links', () => {
  it('is for admins, with a limited lifetime', async () => {
    expect((await send(editor, 'POST', '/shares', { days: 7 })).status).toBe(403)
    expect((await send(editor, 'GET', '/shares')).status).toBe(403)
    expect((await send(admin, 'POST', '/shares', { days: 0 })).status).toBe(400)
    expect((await send(admin, 'POST', '/shares', { days: 91 })).status).toBe(400)
    expect((await send(admin, 'POST', '/shares', { days: 7, label: 'x'.repeat(81) })).status).toBe(400)
    expect((await call('/api/silsilah/shares')).status).toBe(401)
  })

  it('shows the path once, and keeps only the hash of the token', async () => {
    const { share: made, path } = await share(30)
    expect(path).toMatch(/^\/s\/[A-Za-z0-9_-]{32}$/)
    const token = path.slice(3)
    expect(Date.parse(made.expiresAt) - Date.parse(made.createdAt)).toBe(30 * 86_400_000)
    const listed = await (await send(admin, 'GET', '/shares')).text()
    expect(listed).not.toContain(token)
    const stored = await sqlOf((sql) => sql.exec<{ token_hash: string }>('SELECT token_hash FROM silsilah_shares').toArray())
    expect(stored).toHaveLength(1)
    expect(stored[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(stored[0]!.token_hash).not.toBe(token)
  })
})

describe('the shared pages', () => {
  it('open without an account, show names, and no more than a link may', async () => {
    const { dad, kid } = await family()
    const { path } = await share()
    const index = await page(path)
    expect(index.status).toBe(200)
    expect(index.headers.get('Cache-Control')).toBe('no-store')
    expect(index.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(index.headers.get('X-Robots-Tag')).toContain('noindex')
    const html = await index.text()
    for (const name of ['Budi Santoso', 'Siti Aminah', 'Sari Santoso']) expect(html).toContain(name)
    expect(html).toContain('(1960–2020)') // a person who has died
    for (const secret of ['1962', '1990', 'Kudus', 'Solo', 'Jl. Mawar', 'rahasia']) expect(html).not.toContain(secret)
    expect(html).not.toContain('<b>Santoso</b>') // names are escaped
    expect(html).toContain('&lt;b&gt;')
    const one = await (await page(`${path}/${kid.id}`)).text()
    expect(one).toContain('Orang tua')
    expect(one).toContain('Budi Santoso')
    expect(one).toContain('Saudara')
    expect(one).toContain('Sari Santoso')
    const parent = await (await page(`${path}/${dad.id}`)).text()
    expect(parent).toContain('Anak')
    expect(parent).toContain('Pasangan')
    expect(parent).not.toContain('catatan rahasia')
  })

  it('does not call a former wife or husband a partner', async () => {
    const dad = await person({ displayName: 'Budi' })
    await person({ displayName: 'Siti' }, [{ ofPersonId: dad.id, role: 'wife' }])
    await person({ displayName: 'Rina' }, [{ ofPersonId: dad.id, role: 'formerWife' }])
    const { path } = await share()
    const html = await (await page(`${path}/${dad.id}`)).text()
    expect(html).toMatch(/Pasangan(?:(?!Mantan).)*Siti.*Mantan pasangan.*Rina/s)
  })

  it('searches by name', async () => {
    await family()
    const { path } = await share()
    const html = await (await page(`${path}?q=sari`)).text()
    expect(html).toContain('Sari Santoso')
    expect(html).not.toContain('Siti Aminah')
    expect(html).toContain('1 orang')
  })

  it('answer 404 to a wrong, revoked, or expired link, and to a person who does not exist', async () => {
    const { dad } = await family()
    const { share: made, path } = await share()
    expect((await page('/s/abc')).status).toBe(404)
    expect((await page(`/s/${'A'.repeat(32)}`)).status).toBe(404)
    expect((await page(`${path}/tidak-ada`)).status).toBe(404)
    expect((await page(`${path}/${dad.id}`)).status).toBe(200)
    await sqlOf((sql) => sql.exec("UPDATE silsilah_shares SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", made.id))
    expect((await page(path)).status).toBe(404)
    expect((await page(`${path}/${dad.id}`)).status).toBe(404)
    const second = await share()
    expect((await page(second.path)).status).toBe(200)
    expect((await send(admin, 'DELETE', `/shares/${second.share.id}`)).status).toBe(200)
    expect((await page(second.path)).status).toBe(404)
    expect((await send(editor, 'DELETE', `/shares/${second.share.id}`)).status).toBe(403)
    expect((await send(admin, 'DELETE', '/shares/tidak-ada')).status).toBe(404)
  })

  it('writes the creation and the revoking in the history', async () => {
    const { share: made } = await share()
    await send(admin, 'DELETE', `/shares/${made.id}`)
    const page = await (await send(admin, 'GET', '/changes')).json<{ changes: { summary: string }[] }>()
    expect(page.changes.map((change) => change.summary)).toEqual(['Mencabut tautan baca-saja "Arisan".', 'Membuat tautan baca-saja "Arisan", berlaku 7 hari.'])
  })
})

describe('a link that hides the living', () => {
  const LIVING = ['Siti', 'Andi', 'Sari', 'Putri', 'Rahmawati']
  async function tree() {
    const grandpa = await person({ displayName: 'Hartono', gender: 'male', birthDate: '1930-01-01', deathDate: '2001-01-01', notes: 'Kakek dari Andi' })
    const siti = await person({ displayName: 'Siti', birthDate: '1960-02-02' }, [{ ofPersonId: grandpa.id, role: 'daughter' }])
    const andi = await person({ displayName: 'Andi', gender: 'male', birthDate: '1990-03-03', city: 'Solo' }, [{ ofPersonId: siti.id, role: 'son' }])
    const sari = await person({ displayName: 'Sari', gender: 'female', birthDate: '1992-03-03' }, [{ ofPersonId: siti.id, role: 'daughter' }])
    const putri = await person({ displayName: 'Putri', gender: 'female', isDeceased: false }, [{ ofPersonId: andi.id, role: 'wife' }])
    const rahma = await person({ displayName: 'Rahmawati', gender: 'female' })
    return [grandpa, siti, andi, sari, putri, rahma]
  }
  const everyPage = async (path: string, ids: string[]) =>
    Promise.all([path, ...ids.map((id) => `${path}/${id}`)].map(async (url) => (await (await page(url)).text()).replace(/href="[^"]*"/g, '')))

  it('is the default, and says no living name on any page', async () => {
    const people = await tree()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('silsilah.title', ?, '2026-01-01T00:00:00.000Z')", JSON.stringify('Keluarga Rahmawati')))
    const made = await (await send(admin, 'POST', '/shares', { days: 7 })).json<{ share: Share; path: string }>()
    expect(made.share.showLiving).toBe(false)
    const pages = await everyPage(made.path, people.map((p) => p.id))
    for (const html of pages) for (const hidden of [...LIVING, '1960', '1990', '1992', 'Solo', 'Kakek']) expect(html).not.toContain(hidden)
    const [index] = pages
    for (const shown of ['Hartono', '(1930–2001)', 'Anak perempuan Hartono · masih hidup', 'Cucu laki-laki Hartono · masih hidup', 'Cucu perempuan Hartono · masih hidup', 'Perempuan 1 · masih hidup', 'Perempuan 2 · masih hidup', 'Silsilah keluarga', '6 orang']) expect(index).toContain(shown)
  })

  it('does not let a search find a hidden name', async () => {
    await tree()
    const { path } = await share(7, false)
    for (const name of LIVING) expect(await (await page(`${path}?q=${name}`)).text()).toContain('>0 orang')
    expect(await (await page(`${path}?q=cucu`)).text()).toContain('>2 orang')
  })

  it('covers a link that was made before the choice existed', async () => {
    await tree()
    const { share: made, path } = await share(7, true)
    expect(await (await page(path)).text()).toContain('Andi')
    // A row written without the column, as every earlier link was, gets the default.
    await sqlOf((sql) => {
      const old = sql.exec<{ token_hash: string; expires_at: string }>('SELECT token_hash, expires_at FROM silsilah_shares WHERE id = ?', made.id).one()
      sql.exec('DELETE FROM silsilah_shares')
      sql.exec("INSERT INTO silsilah_shares (id, token_hash, created_at, expires_at, created_by) VALUES ('lama', ?, ?, ?, 'owner')", old.token_hash, old.expires_at, old.expires_at)
    })
    expect(await (await page(path)).text()).not.toContain('Andi')
  })
})
