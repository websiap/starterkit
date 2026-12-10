import { describe, expect, it } from 'vitest'
import { FileText, Plus } from 'lucide-react'
import { commandList, filterCommands, formatShortcut, matchShortcut, searchers } from '@/ui/command/commands'
import type { ClientPlugin } from '@/ui/pages'
import type { AuthUser } from '@/features/auth/contract'

/** A signed-in user with `role`, for the sidebar and palette functions. */
const userAs = (role: 'admin' | 'member'): AuthUser => ({ id: 1, username: 'u', role, must_change_password: false, active: true, created_at: '' })

const clients = (entries: Record<string, ClientPlugin>) => Object.fromEntries(Object.entries(entries).map(([name, client]) => [
  name === 'project' ? '/src/project/client.tsx' : `/src/features/${name}/client.ts`, { default: client },
]))

const key = (key: string, mods: Partial<Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>> = {}) =>
  ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods }) as KeyboardEvent

describe('commandList', () => {
  const modules = clients({
    notes: {
      nav: [{ area: 'app', path: '/app/notes', label: 'Catatan', icon: FileText, order: 20 }],
      commands: [{ id: 'notes.new', area: 'app', label: 'Catatan baru', keywords: ['tulis'], shortcut: 'shift+n', href: '/app/notes/new', icon: Plus }],
    },
    users: {
      nav: [{ area: 'admin', path: '/admin/users', label: 'Pengguna', icon: FileText, order: 10 }],
      commands: [{ id: 'users.new', area: 'admin', label: 'Pengguna baru', href: '/admin/users?new=1' }],
    },
  })

  it('opens a sidebar page at its href(user), named by its path', () => {
    const live = clients({ shop: { nav: [{ area: 'app', path: '/app/shop/go/orders', href: (user: AuthUser) => `/app/shop/${user.id}/orders`, label: 'Pesanan', icon: FileText, order: 1 }] } })
    expect(commandList('app', userAs('member'), live, {}).find((c) => c.id === 'page:/app/shop/go/orders')?.href).toBe('/app/shop/1/orders')
  })

  it('lists the sidebar pages of the area, then the plugins\' commands', () => {
    const list = commandList('app', userAs('member'), modules, {})
    expect(list.map((command) => command.id)).toEqual(['page:/app/notes', 'notes.new'])
    expect(list[0]).toMatchObject({ label: 'Catatan', group: 'Halaman', href: '/app/notes' })
    expect(list[1]).toMatchObject({ group: 'Perintah', shortcut: 'shift+n' })
  })

  it('follows combined areas: admins get the /admin pages and commands on every page', () => {
    expect(commandList('app', userAs('admin'), modules, { areas: 'combined' }).map((command) => command.id)).toEqual(['page:/app/notes', 'page:/admin/users', 'notes.new', 'users.new'])
    expect(commandList('app', userAs('member'), modules, { areas: 'combined' }).map((command) => command.id)).toEqual(['page:/app/notes', 'notes.new'])
  })

  it('leaves out disabled plugins and commands for another role', () => {
    const withRole = clients({ notes: { commands: [{ id: 'a', area: 'app', label: 'Untuk admin', href: '/app/x', role: 'admin' }] } })
    expect(commandList('app', userAs('member'), withRole, {})).toEqual([])
    expect(commandList('app', userAs('admin'), withRole, {}).map((command) => command.id)).toEqual(['a'])
    expect(commandList('app', userAs('member'), modules, { disabled: ['notes'] })).toEqual([])
  })

  it('refuses two commands with the same shortcut in an area', () => {
    const clash = clients({
      a: { commands: [{ id: 'a', area: 'app', label: 'A', shortcut: 'shift+i', href: '/a' }] },
      b: { commands: [{ id: 'b', area: 'app', label: 'B', shortcut: 'Shift+I', href: '/b' }] },
    })
    expect(() => commandList('app', userAs('member'), clash, {})).toThrow(/shift\+i.*a.*b/i)
  })
})

describe('searchers', () => {
  it('collects the search functions of enabled clients', async () => {
    const modules = clients({
      notes: { search: async (query) => [{ id: 'n1', label: `Catatan ${query}`, group: 'Catatan', href: '/app/notes/1' }] },
      other: {},
    })
    const found = searchers(modules, {})
    expect(found).toHaveLength(1)
    expect(await found[0]!('x', 'app')).toEqual([{ id: 'n1', label: 'Catatan x', group: 'Catatan', href: '/app/notes/1' }])
    expect(searchers(modules, { disabled: ['notes'] })).toHaveLength(0)
  })
})

describe('filterCommands', () => {
  const list = [
    { id: '1', label: 'Faktur penjualan', group: 'Halaman', keywords: ['invoice'] },
    { id: '2', label: 'Faktur baru', group: 'Perintah' },
    { id: '3', label: 'Pelanggan', group: 'Halaman' },
  ]

  it('matches every word against the label and keywords, ignoring case', () => {
    expect(filterCommands(list, 'faktur').map((c) => c.id)).toEqual(['1', '2'])
    expect(filterCommands(list, 'INVOICE').map((c) => c.id)).toEqual(['1'])
    expect(filterCommands(list, 'faktur baru').map((c) => c.id)).toEqual(['2'])
    expect(filterCommands(list, '').map((c) => c.id)).toEqual(['1', '2', '3'])
  })

  it('ranks labels that start with the query first', () => {
    expect(filterCommands(list, 'baru').map((c) => c.id)).toEqual(['2'])
    expect(filterCommands([{ id: 'a', label: 'Daftar pelanggan', group: 'x' }, { id: 'b', label: 'Pelanggan', group: 'x' }], 'pel').map((c) => c.id)).toEqual(['b', 'a'])
  })
})

describe('shortcuts', () => {
  it('match a key with its modifiers exactly', () => {
    expect(matchShortcut('shift+i', key('I', { shiftKey: true }))).toBe(true)
    expect(matchShortcut('shift+i', key('i'))).toBe(false)
    expect(matchShortcut('shift+i', key('I', { shiftKey: true, ctrlKey: true }))).toBe(false)
    expect(matchShortcut('mod+k', key('k', { metaKey: true }), true)).toBe(true)
    expect(matchShortcut('mod+k', key('k', { ctrlKey: true }), false)).toBe(true)
    expect(matchShortcut('mod+k', key('k', { ctrlKey: true }), true)).toBe(false)
    expect(matchShortcut('?', key('?', { shiftKey: true }))).toBe(true)
  })

  it('format for the platform', () => {
    expect(formatShortcut('shift+i', false)).toBe('Shift+I')
    expect(formatShortcut('mod+k', true)).toBe('⌘K')
    expect(formatShortcut('mod+k', false)).toBe('Ctrl+K')
    expect(formatShortcut('shift+i', true)).toBe('⇧I')
  })
})
