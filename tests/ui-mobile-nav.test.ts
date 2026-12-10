import { describe, expect, it } from 'vitest'
import { Home } from 'lucide-react'
import { mobileNavSplit, type NavGroup } from '@/ui/pages'

const item = (path: string, label = path) => ({ path, href: path, label, icon: Home })
const groups: NavGroup[] = [
  { label: 'Menu', items: [item('/app'), item('/app/orang'), item('/app/riwayat'), item('/app/impor')] },
  { label: 'Pengelolaan', items: [item('/admin/users'), item('/admin/settings')] },
]

describe('mobileNavSplit', () => {
  it('makes buttons of the primary entries, in the order given, and keeps the rest for the drawer', () => {
    const { tabs, more } = mobileNavSplit(groups, ['/app/riwayat', '/app'])
    expect(tabs.map((tab) => tab.path)).toEqual(['/app/riwayat', '/app'])
    expect(more.map((group) => [group.label, group.items.map((entry) => entry.path)])).toEqual([
      ['Menu', ['/app/orang', '/app/impor']],
      ['Pengelolaan', ['/admin/users', '/admin/settings']],
    ])
  })

  it('leaves out a primary path the user does not see, and drops a group that ends up empty', () => {
    const { tabs, more } = mobileNavSplit(groups, ['/app', '/admin/tidak-ada', '/admin/users', '/admin/settings'])
    expect(tabs.map((tab) => tab.path)).toEqual(['/app', '/admin/users', '/admin/settings'])
    expect(more.map((group) => group.label)).toEqual(['Menu'])
  })

  it('sends everything to the drawer when no path is primary, and nothing when there is no navigation', () => {
    expect(mobileNavSplit(groups, []).tabs).toEqual([])
    expect(mobileNavSplit(groups, []).more).toEqual(groups)
    expect(mobileNavSplit([], ['/app'])).toEqual({ tabs: [], more: [] })
  })
})
