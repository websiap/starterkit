import { call, bootstrapAdmin, cookieOf } from '../../../tests/helpers'
import { describe, expect, it } from 'vitest'
import { pickAssignee } from './assignment'
import type { CampaignCsPage, CampaignDetail } from './contract'

const PASS = 'Permanent-member-123!'

/** An account made by the administrator, its temporary password already replaced: its id and a session. */
async function member(admin: string, number: string) {
  const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: PASS, role: 'member' } })
  const { user } = await created.json<{ user: { id: number } }>()
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  return { id: user.id, cookie: cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } })) }
}

/** A published campaign to staff. */
async function published(admin: string, title = 'Santunan Yatim') {
  const categories = (await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()).categories
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title, categoryId: categories[0]!.id, currency: 'IDR' } })).json<{ campaign: CampaignDetail }>()
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
  return made.campaign.id
}

const team = async (admin: string, id: number) => (await call(`/api/admin/kampanye/${id}/cs`, { cookie: admin })).json<CampaignCsPage>()
const setMember = (admin: string, id: number, userId: number, weight: number | null) =>
  call(`/api/admin/kampanye/${id}/cs`, { method: 'PUT', cookie: admin, body: { userId, weight } })

describe('the weighted CS team', () => {
  it('takes only active CS members, with a weight of 1–1000', async () => {
    const { cookie: admin, user: adminUser } = await bootstrapAdmin('6281100000001')
    const plain = await member(admin, '6281200000001')
    const helper = await member(admin, '6281200000002')
    const idle = await member(admin, '6281200000003')
    await call(`/api/admin/anggota/${helper.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
    await call(`/api/admin/anggota/${idle.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
    await call(`/api/admin/users/${idle.id}`, { method: 'PUT', cookie: admin, body: { active: false } })
    const id = await published(admin)

    const empty = await team(admin, id)
    expect(empty.members).toEqual([])
    // Only the active CS member is offered; the plain member, the deactivated CS and the administrator are not.
    expect(empty.eligible).toEqual([{ userId: helper.id, name: expect.any(String) }])

    expect((await setMember(admin, id, plain.id, 1)).status).toBe(400)
    expect((await setMember(admin, id, idle.id, 1)).status).toBe(400)
    expect((await setMember(admin, id, adminUser.id, 1)).status).toBe(409)
    expect((await setMember(admin, id, helper.id, 0)).status).toBe(400)
    expect((await setMember(admin, id, helper.id, 1001)).status).toBe(400)
    expect((await setMember(admin, id, helper.id, 2.5)).status).toBe(400)
    expect((await setMember(admin, id, 999, 1)).status).toBe(404)
    const added = await (await setMember(admin, id, helper.id, 3)).json<CampaignCsPage>()
    expect(added.members).toEqual([{ userId: helper.id, name: expect.any(String), weight: 3, assigned: 0, canMarkPaid: true }])
    expect(added.eligible).toEqual([])
    // Adding again reweights instead of duplicating; removing takes the member off but keeps them eligible.
    expect((await (await setMember(admin, id, helper.id, 1)).json<CampaignCsPage>()).members[0]!.weight).toBe(1)
    const removed = await (await setMember(admin, id, helper.id, null)).json<CampaignCsPage>()
    expect(removed.members).toEqual([])
    expect(removed.eligible).toEqual([{ userId: helper.id, name: expect.any(String) }])
    expect((await setMember(admin, id, helper.id, null)).status).toBe(200)
  })

  it('is per campaign and administrator-only', async () => {
    const { cookie: admin } = await bootstrapAdmin('6281100000001')
    const helper = await member(admin, '6281200000002')
    await call(`/api/admin/anggota/${helper.id}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
    const first = await published(admin)
    const second = await published(admin, 'Wakaf Sumur')
    await setMember(admin, first, helper.id, 2)
    expect((await team(admin, first)).members).toHaveLength(1)
    expect((await team(admin, second)).members).toEqual([])
    expect((await call(`/api/admin/kampanye/${first}/cs`, { cookie: helper.cookie })).status).toBe(403)
    expect((await call(`/api/admin/kampanye/${first}/cs`, { method: 'PUT', cookie: helper.cookie, body: { userId: helper.id, weight: 1 } })).status).toBe(403)
    expect((await call(`/api/admin/kampanye/${first}/cs`)).status).toBe(401)
    expect((await call(`/api/admin/kampanye/${first}/cs`, { method: 'PUT', body: { userId: helper.id, weight: 1 } })).status).toBe(401)
  })
})

describe('pickAssignee', () => {
  it('divides the work by weight, deterministically, and survives a full circle', async () => {
    const members = [{ userId: 7, weight: 3 }, { userId: 4, weight: 2 }, { userId: 9, weight: 1 }]
    const picks = Array.from({ length: 6 }, (_, seed) => pickAssignee(members, seed))
    // Sequence 0..5 over weights 2,3,1 (ordered by user id: 4 twice, 7 three times, 9 once).
    expect(picks).toEqual([4, 4, 7, 7, 7, 9])
    // The circle closes: seed 6 starts over, so any seed gives the same member as seed mod 6.
    expect(picks.concat(Array.from({ length: 6 }, (_, seed) => pickAssignee(members, seed + 6)))).toEqual([...picks, ...picks])
    expect(Array.from({ length: 60 }, (_, seed) => pickAssignee(members, seed))
      .filter(userId => userId === 7)).toHaveLength(30)
    expect(pickAssignee([], 0)).toBe(null)
    expect(pickAssignee([{ userId: 5, weight: 1000 }], 123_456)).toBe(5)
  })
})
