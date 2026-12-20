// Clients (SPEC section 11, TC-33): a site has at most one client, and deleting a client keeps its sites.
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { parseClientInput, SITE_MESSAGES, type ActivityEntry, type Client } from './contract'
import { addSite, getSite, member, raw } from './test-helpers'

const create = (cookie: string, body: unknown) => call('/api/clients', { method: 'POST', cookie, body })
const clients = async (cookie: string) => (await call('/api/clients', { cookie })).json<Client[]>()
const setClient = (cookie: string, site: number, client_id: unknown) => call(`/api/sites/${site}`, { method: 'PATCH', cookie, body: { client_id } })
async function client(cookie: string, name: string, email = '') {
  const response = await create(cookie, { name, email, notes: '' })
  expect(response.status).toBe(201)
  return response.json<Client>()
}
const log = () => raw<ActivityEntry & { site_id: number | null }>(`SELECT * FROM sit_activity WHERE action LIKE '%klien%' ORDER BY id`)

describe('clients', () => {
  it('TC-33: a site has at most one client, and deleting the client keeps the site', async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'CV Batik Sekar', 'pemilik@batiksekar.my.id')
    const klinik = await client(cookie, 'Klinik Sehat')
    const site = (await addSite(cookie, 'Toko Batik')).site.id

    expect((await setClient(cookie, site, sekar.id)).status).toBe(200)
    expect(await getSite(cookie, site)).toMatchObject({ client_id: sekar.id, client_name: 'CV Batik Sekar' })
    // Another client replaces the first one: there is one column, not a list.
    expect((await setClient(cookie, site, klinik.id)).status).toBe(200)
    expect(await getSite(cookie, site)).toMatchObject({ client_id: klinik.id, client_name: 'Klinik Sehat' })
    expect((await clients(cookie)).map(c => [c.name, c.sites])).toEqual([['CV Batik Sekar', 0], ['Klinik Sehat', 1]])

    const removed = await call(`/api/clients/${klinik.id}`, { method: 'DELETE', cookie })
    expect(await removed.json()).toEqual({ sites: 1 })
    expect(await getSite(cookie, site)).toMatchObject({ name: 'Toko Batik', client_id: null, client_name: null })
    expect((await clients(cookie)).map(c => c.name)).toEqual(['CV Batik Sekar'])

    // Clearing it, and a client that does not exist.
    expect((await setClient(cookie, site, sekar.id)).status).toBe(200)
    expect((await setClient(cookie, site, null)).status).toBe(200)
    expect((await getSite(cookie, site)).client_id).toBeNull()
    const gone = await setClient(cookie, site, klinik.id)
    expect(gone.status).toBe(400)
    expect(await gone.json()).toEqual({ error: SITE_MESSAGES.noClient })
    expect((await setClient(cookie, site, 'satu')).status).toBe(400)

    expect((await log()).map(entry => [entry.action, entry.target])).toEqual([
      ['Tambah klien', 'CV Batik Sekar'], ['Tambah klien', 'Klinik Sehat'],
      ['Ubah klien situs', 'CV Batik Sekar'], ['Ubah klien situs', 'Klinik Sehat'],
      ['Hapus klien', 'Klinik Sehat'],
      ['Ubah klien situs', 'CV Batik Sekar'], ['Ubah klien situs', 'Tanpa klien'],
    ])
  })

  it('changes a client, and checks what is sent', async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'Sekar')
    const changed = await call(`/api/clients/${sekar.id}`, { method: 'PUT', cookie, body: { name: ' CV Batik Sekar ', email: 'a@b.id', notes: 'Bayar tahunan' } })
    expect(await changed.json()).toMatchObject({ name: 'CV Batik Sekar', email: 'a@b.id', notes: 'Bayar tahunan', sites: 0 })
    for (const body of [{ name: '' }, { name: 'x'.repeat(101) }, { name: 'A', email: 'bukan email' }, { name: 'A', notes: 'x'.repeat(5001) }, null]) {
      const response = await create(cookie, body)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: SITE_MESSAGES.badClient })
    }
    expect(parseClientInput({ name: 'A' })).toEqual({ name: 'A', email: '', notes: '' })
    expect((await call('/api/clients/999', { method: 'PUT', cookie, body: { name: 'A' } })).status).toBe(404)
    expect((await call('/api/clients/999', { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('answers a member as if there were no clients', async () => {
    const { cookie } = await bootstrapAdmin()
    const sekar = await client(cookie, 'Sekar')
    const other = await member(cookie)
    expect(await clients(other)).toEqual([])
    expect((await create(other, { name: 'A' })).status).toBe(404)
    expect((await call(`/api/clients/${sekar.id}`, { method: 'PUT', cookie: other, body: { name: 'B' } })).status).toBe(404)
    expect((await call(`/api/clients/${sekar.id}`, { method: 'DELETE', cookie: other })).status).toBe(404)
    expect((await clients(cookie)).map(c => c.name)).toEqual(['Sekar'])
  })
})
