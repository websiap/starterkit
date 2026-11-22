import { describe, expect, it } from 'vitest'
import type { Category } from './contract'
import { DEFAULT_DONOR, DEFAULT_TEXTS, FIELD_TYPE_LABELS, FORM_DEFAULTS, FORM_TYPE_META, FORM_TYPES } from './form-meta'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const PASS = 'Permanent-member-123!'

/** An account made by the administrator, its temporary password already replaced: its id and a session. */
async function member(admin: string, number: string, role: 'member' = 'member') {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASSWORD, role } })
  const { user } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: PASS } })
  return { id: user.id, cookie: cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } })) }
}

const firstCategoryId = async (cookie: string) => {
  const { categories } = await (await call('/api/admin/kategori', { cookie })).json<{ categories: Category[] }>()
  return categories[0]!.id
}

const create = async (cookie: string, over: Record<string, unknown> = {}) => {
  const categoryId = await firstCategoryId(cookie)
  const response = await call('/api/admin/kampanye', { method: 'POST', cookie, body: { slug: 'santunan-yatim', title: 'Santunan Yatim Ramadhan', categoryId, currency: 'IDR', target: null, deadline: null, location: '', locationUrl: '', listed: true, ...over } })
  expect(response.status).toBe(200)
  const { campaign } = await response.json<{ campaign: { id: number; formType: string | null } }>()
  return campaign
}

const getForm = async (cookie: string, id: number) =>
  (await call(`/api/admin/kampanye/${id}/formulir`, { cookie })).json<{ form: { version: number; type: string; config: unknown; since: number | null } }>()

const putForm = (cookie: string, id: number, body: unknown) => call(`/api/admin/kampanye/${id}/formulir`, { method: 'PUT', cookie, body })

const bebas = {
  type: 'bebas',
  config: { min: 10000, max: 100000000, suggest: 50000 },
  donor: DEFAULT_DONOR,
  fields: [],
  formula: null,
  texts: DEFAULT_TEXTS,
}

describe('the donation form', () => {
  it("starts at version 1 with the first variant's defaults, and the header names the type", async () => {
    const { cookie } = await bootstrapAdmin()
    const campaign = await create(cookie)
    expect(campaign.formType).toBe('preset-card')
    const { form } = await getForm(cookie, campaign.id)
    expect([form.version, form.type, typeof form.since]).toEqual([1, 'preset-card', 'number'])
    expect(form.config).toEqual(FORM_DEFAULTS['preset-card'])
  })

  it('saves an edited form as a new immutable version, and an identical save changes nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    const campaign = await create(cookie)
    const saved = await putForm(cookie, campaign.id, bebas)
    expect(saved.status).toBe(200)
    const { form } = await saved.json<{ form: { version: number; type: string; since: number | null } }>()
    expect([form.version, form.type]).toEqual([2, 'bebas'])
    expect(form.since).not.toBeNull()
    expect((await getForm(cookie, campaign.id)).form).toEqual(form)
    // An identical save is a no-op: the version and its timestamp stay — including when the editor echoes the
    // config's `kind` discriminator back, as the browser copy does.
    const again = await putForm(cookie, campaign.id, bebas)
    expect((await again.json<{ form: { version: number } }>()).form.version).toBe(2)
    const echoed = await putForm(cookie, campaign.id, { ...bebas, config: { ...bebas.config, kind: 'bebas' } })
    expect((await echoed.json<{ form: { version: number } }>()).form.version).toBe(2)
    // A kind that disagrees with the type is refused.
    expect((await putForm(cookie, campaign.id, { ...bebas, config: { ...bebas.config, kind: 'zakat' } })).status).toBe(400)
    // A further edit becomes version 3.
    const edited = await putForm(cookie, campaign.id, { ...bebas, config: { ...bebas.config, suggest: 25000 } })
    expect((await edited.json<{ form: { version: number } }>()).form.version).toBe(3)
    // The detail follows the current type, for the workspace header.
    const { campaign: detail } = await (await call(`/api/admin/kampanye/${campaign.id}`, { cookie })).json<{ campaign: { formType: string | null } }>()
    expect(detail.formType).toBe('bebas')
  })

  it('refuses malformed payloads, bad formulas and duplicate field names', async () => {
    const { cookie } = await bootstrapAdmin()
    const campaign = await create(cookie)
    const bad: unknown[] = [
      { ...bebas, type: 'qurban' }, // config does not match the type
      { ...bebas, config: { min: 10000, max: 100000000 } }, // missing keys
      { ...bebas, config: { min: 10000, max: 100000000, suggest: -5 } },
      { ...bebas, extra: 1 }, // unknown key
      { ...bebas, donor: { ...DEFAULT_DONOR, sapaan: true, sapaanOptions: '  ' } },
      { ...bebas, fields: [{ label: 'Jumlah anak', type: 'tanggal', req: false, options: [] }] },
      { ...bebas, formula: { on: true, expr: 'total +' } },
      { ...bebas, formula: { on: true, expr: 'nominal * 2' } }, // unknown name
      { ...bebas, formula: { on: true, expr: 'total / 0' } },
      { ...bebas, texts: { ...DEFAULT_TEXTS, button: 'x'.repeat(41) } },
    ]
    for (const body of bad) expect((await putForm(cookie, campaign.id, body)).status).toBe(400)
    // Two `angka` fields with the same label collide under one formula name.
    const fields = [{ label: 'Jumlah anak', type: 'angka', req: false, options: [] }, { label: 'jumlah anak', type: 'angka', req: false, options: [] }]
    expect((await putForm(cookie, campaign.id, { ...bebas, fields, formula: { on: true, expr: 'total' } })).status).toBe(400)
    // A well-formed formula with an `angka` field is accepted, and its version counts.
    const ok = await putForm(cookie, campaign.id, {
      ...bebas,
      fields: [{ label: 'Jumlah anak yang disantuni', type: 'angka', req: false, options: [] }],
      formula: { on: true, expr: 'total + jumlah_anak_yang_disantuni * 50000' },
    })
    expect(await ok.json()).toEqual(expect.objectContaining({ form: expect.anything() }))
  })

  it('lets only an administrator save, and every campaign (a copy too) starts with its own version 1', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const source = await create(admin)
    const copy = await create(admin, { slug: 'santunan-yatim-2', title: 'Santunan Yatim Kedua', copyFrom: source.id })
    for (const campaign of [source, copy]) {
      const { form } = await getForm(admin, campaign.id)
      expect([form.version, form.type]).toEqual([1, 'preset-card'])
    }
    const others = await member(admin, '6281200000042')
    expect((await putForm(others.cookie, source.id, bebas)).status).toBe(403)
    expect((await putForm(admin, source.id, bebas)).status).toBe(200)
  })

  it("exposes every variant's metadata the editor renders", () => {
    expect(FORM_TYPES.map(type => FORM_TYPE_META[type].label).length).toBe(8)
    expect(Object.keys(FIELD_TYPE_LABELS)).toEqual(['angka', 'teks', 'pilihan'])
  })
})
