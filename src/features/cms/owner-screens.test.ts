// The owner's screens (SPEC §7.2, step 7.5): advanced mode is off by default and only hides screens, and every content
// type has its sidebar entry under "Konten".
import { beforeEach, describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { ContentTypeSummary } from '@/features/cms/content-types/contract'
import { showInSidebar, sidebar } from '@/features/cms/admin/sidebar'
import client from '@/features/cms/client'
import type { SettingsMap } from '@/features/settings/contract'
import project from '@/project/config'
import { navGroups, type ClientPlugin } from '@/ui/pages'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  sidebar.reset()
})

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const types = async () => (await api('types')).json<ContentTypeSummary[]>()
const settings = async () => (await (await api('settings')).json<{ settings: SettingsMap }>()).settings
const advanced = async (value: boolean) => {
  const response = await api('settings/cms', 'PUT', { changes: { 'cms.advanced': value } })
  expect(response.status, await response.clone().text()).toBe(200)
}
const owner = { id: 1, username: 'admin', role: 'admin', must_change_password: false } as AuthUser
const menu = () => Object.fromEntries(navGroups('admin', owner, { '/src/features/cms/client.ts': { default: client } }, {})
  .map(group => [group.label, group.items.map(item => item.label)]))

const addProduct = async () => {
  const definition = { formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama', fields: [{ name: 'nama', type: 'text', label: 'Nama', required: true, public: true }] }
  const { dryRun } = await (await api('types/dry-run', 'POST', definition)).json<{ dryRun: { baseVersion: number } }>()
  expect((await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })).ok).toBe(true)
}

describe('Mode lanjutan', () => {
  it('is off until an admin turns it on, and hides the technical screens from the sidebar', async () => {
    expect((await settings())['cms.advanced']).toMatchObject({ value: false })
    showInSidebar(await types(), await settings())
    expect(menu()).toEqual({ Konten: ['Dashboard', 'Artikel', 'Halaman', 'Kategori', 'Media', 'Jenis konten'], 'Tampilan situs': ['Menu', 'Beranda', 'Tampilan'] })

    await advanced(true)
    expect(showInSidebar(await types(), await settings())).toBe(true)
    expect(menu()['Mode lanjutan']).toEqual(['Impor & ekspor jenis', 'Template', 'Migrasi skema'])

    await advanced(false)
    showInSidebar(await types(), await settings())
    expect(menu()['Mode lanjutan']).toBeUndefined()
  })

  it('puts the starter screens under “Kelola”, so that “Menu” names the site menus only', () => {
    const clients = import.meta.glob<{ default: ClientPlugin }>('/src/features/*/client.ts', { eager: true })
    const groups = Object.fromEntries(navGroups('admin', owner, clients, project).map(group => [group.label, group.items.map(item => item.label)]))
    expect(Object.keys(groups)).toEqual(['Konten', 'Tampilan situs', 'Kelola'])
    expect(groups.Kelola).toEqual(['Pengaturan', 'Pengguna', 'Logo & aplikasi', 'Backup'])
  })

  it('reads Konten, Tampilan situs, Kelola, then Mode lanjutan, with the owner’s types under Konten', async () => {
    await addProduct()
    await advanced(true)
    showInSidebar(await types(), await settings())
    const clients = import.meta.glob<{ default: ClientPlugin }>('/src/features/*/client.ts', { eager: true })
    const groups = navGroups('admin', owner, clients, project)
    expect(groups.map(group => group.label)).toEqual(['Konten', 'Tampilan situs', 'Kelola', 'Mode lanjutan'])
    expect(groups[0]!.items.map(item => item.label)).toEqual(['Dashboard', 'Artikel', 'Halaman', 'Kategori', 'Produk', 'Media', 'Jenis konten'])
  })

  it('hides screens only: the API answers an admin the same either way', async () => {
    expect((await api('templates')).status).toBe(200)
    await addProduct()
    expect((await api('types/produk')).status).toBe(200)
  })
})

describe('the sidebar', () => {
  it('lists every content type under "Konten", and says when it changed', async () => {
    showInSidebar(await types(), await settings())
    expect(showInSidebar(await types(), await settings())).toBe(false)
    await addProduct()
    expect(showInSidebar(await types(), await settings())).toBe(true)
    expect(menu().Konten).toEqual(['Dashboard', 'Artikel', 'Halaman', 'Kategori', 'Produk', 'Media', 'Jenis konten'])
  })
})
