import { describe, expect, it } from 'vitest'
import { PROJECT } from '@/app.config'
import type { AuthUser } from '@/features/auth/contract'
import { clientModules } from '@/ui/clients'
import { navGroups } from '@/ui/pages'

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
