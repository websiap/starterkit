import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROJECT, navLabel, roleLabel, roleTitle } from '@/app.config'
import { accountSession, bootstrapAdmin, call } from './helpers'

// ProjectConfig `roleLabels` and `nav.rename`, whatever this project sets.
const ownRoles = PROJECT.roleLabels
const ownNav = PROJECT.nav
beforeEach(() => { delete PROJECT.roleLabels; delete PROJECT.nav })
afterEach(() => {
  if (ownRoles === undefined) delete PROJECT.roleLabels; else PROJECT.roleLabels = ownRoles
  if (ownNav === undefined) delete PROJECT.nav; else PROJECT.nav = ownNav
})

describe('role names', () => {
  it('are the starter’s without roleLabels: lower case in a sentence, a capital standing alone', () => {
    expect([roleLabel('admin'), roleLabel('member')]).toEqual(['admin', 'member'])
    expect([roleTitle('admin'), roleTitle('member')]).toEqual(['Admin', 'Member'])
  })

  it('are the project’s as written, and the starter’s for a role it does not name', () => {
    PROJECT.roleLabels = { member: 'Tim CS' }
    expect([roleLabel('member'), roleTitle('member')]).toEqual(['Tim CS', 'Tim CS'])
    expect([roleLabel('admin'), roleTitle('admin')]).toEqual(['admin', 'Admin'])
  })

  it('uses the renamed role in API error messages', async () => {
    PROJECT.roleLabels = { admin: 'Pengelola' }
    const { cookie: admin } = await bootstrapAdmin()
    const member = await accountSession(admin, 'budi')
    const response = await call('/api/admin/users', { cookie: member })
    expect(response.status).toBe(403)
    expect((await response.json<{ error: string }>()).error).toBe('Hanya Pengelola.')
  })
})

describe('menu names', () => {
  it('returns the fallback without nav.rename, and the renamed label for the matching path', () => {
    expect(navLabel('/admin/settings', 'Pengaturan')).toBe('Pengaturan')
    PROJECT.nav = { rename: { '/admin/settings': 'Setelan', '/app/mcp': 'Asisten AI' } }
    expect(navLabel('/admin/settings', 'Pengaturan')).toBe('Setelan')
    expect(navLabel('/app/mcp', 'Koneksi MCP')).toBe('Asisten AI')
    expect(navLabel('/admin/users', 'Pengguna')).toBe('Pengguna')
  })
})
