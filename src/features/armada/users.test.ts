import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { PASSWORD } from '../../../tests/helpers'
import { numberSearch, phoneText } from './phone'
import { office } from './test-kit'

describe('the admin\'s list of users', () => {
  it('writes a login number as people do, and leaves a plain name alone', () => {
    expect(phoneText('6281234567890')).toBe('0812-3456-7890')
    expect(phoneText('62811222333')).toBe('0811-2223-33')
    expect(phoneText('62215551234')).toBe('0215551234')
    expect(phoneText('60123456789')).toBe('+60123456789')
    expect(phoneText('admin')).toBe('admin')
  })

  it('turns a typed number, or the start or middle of one, into stored digits', () => {
    for (const typed of ['0812-3456', '+62 812 3456', '62812 3456', '0062 (812) 3456']) expect(numberSearch(typed)).toBe('628123456')
    expect(numberSearch('3456-78')).toBe('345678')
    for (const typed of ['Rina', 'Rina 08', '-', '']) expect(numberSearch(typed)).toBe(typed)
  })

  it('finds an account by number however it is typed, and by name', async () => {
    const o = await office()
    for (const [username, display_name] of [['081234567890', 'Rina'], ['081399998888', 'Dewi']]) {
      expect((await o.post('/api/admin/users', { username, password: PASSWORD, role: 'member', display_name })).ok).toBe(true)
    }
    const find = async (q: string) => (await (await o.get(`/api/admin/armada/users?${new URLSearchParams({ q })}`)).json<ListPage<AuthUser>>()).items.map((user) => user.display_name)
    for (const q of ['081234567890', '0812 3456 7890', '0812-3456', '+62 812-3456-7890', '6281234567890', '4567 890', 'rina']) expect(await find(q)).toEqual(['Rina'])
    expect(await find('08')).toHaveLength(2)
    // As "Pemesan" in Pesan Mobil asks.
    const active = await (await o.get('/api/admin/armada/users?q=%2B62+813-9999&status=active&sort=username')).json<ListPage<AuthUser>>()
    expect(active.items.map((user) => user.display_name)).toEqual(['Dewi'])
    expect(await find('0855')).toEqual([])
  })

  it('answers admins only', async () => {
    const o = await office(), { cookie } = await o.employee('budi')
    expect((await o.get('/api/admin/armada/users', cookie)).status).toBe(403)
    expect((await o.get('/api/admin/armada/users', '')).status).toBe(401)
  })
})
