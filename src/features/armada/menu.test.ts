import { describe, expect, it } from 'vitest'
import { PROJECT } from '@/app.config'
import type { AuthUser } from '@/features/auth/contract'
import { clientModules } from '@/ui/clients'
import { navGroups } from '@/ui/pages'
import { listOf } from './app/lists'

const menu = (role: AuthUser['role']) => navGroups('app', { role } as AuthUser, clientModules, PROJECT)
  .map((group) => [group.label, group.items.map((item) => item.path)])
const everyone = ['Menu', ['/app', '/app/pesan', '/app/pesanan', '/app/kalender']]

describe('the sidebar', () => {
  it('shows an employee no management', () => {
    expect(menu('member')).toEqual([everyone])
  })

  it('groups an admin\'s daily pages in /app and the setup pages under "Sistem"', () => {
    expect(menu('admin')).toEqual([
      everyone,
      ['Pengelolaan', ['/app/semua-pesanan', '/app/mobil', '/app/pengguna', '/app/laporan']],
      ['Sistem', ['/admin/settings', '/admin/brand', '/admin/backup']],
    ])
  })
})

describe('the menu entry a booking page belongs to', () => {
  it('is "Semua Pesanan" for an admin on somebody else\'s booking, wherever the link led', () => {
    expect(listOf('/app/pesanan/7', false).to).toBe('/app/semua-pesanan')
    expect(listOf('/app/semua-pesanan/7', false).to).toBe('/app/semua-pesanan')
  })

  it('is "Pesanan Saya" for one\'s own booking, unless it was opened from the list of all', () => {
    expect(listOf('/app/pesanan/7', true).to).toBe('/app/pesanan')
    expect(listOf('/app/semua-pesanan/7', true).to).toBe('/app/semua-pesanan')
  })

  it('has a page under both entries', () => {
    const pages = Object.keys(import.meta.glob('./routes/app/**/*.tsx'))
    for (const list of ['pesanan', 'semua-pesanan']) expect(pages).toEqual(expect.arrayContaining([`./routes/app/${list}/index.tsx`, `./routes/app/${list}/[id].tsx`]))
  })
})
