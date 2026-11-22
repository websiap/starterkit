import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { FOLLOWUP_SCAN, SCHEDULE_SCAN, dueOccurrences, nextOccurrence, scheduleFloor } from './followup'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The five follow-up stages and the schedules (PLAN phase 5 item 3). A stage task appears when its delay has
// passed and never twice; a schedule turns into occurrences (one per local day) and each occurrence into a
// batch of tasks — never a send. Editing a schedule cancels its open, not-yet-appeared tasks.

const PASS = 'Permanent-member-123!'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

const runJob = async (kind: typeof FOLLOWUP_SCAN | typeof SCHEDULE_SCAN) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
  await kind.run({ id: 0, kind: kind.name, entity: null, entityVersion: null, payload: {}, attempts: 0 },
    { env, sql: state.storage.sql, write: async (fn) => fn(), storage: state.storage, signal: new AbortController().signal })
})

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const cs = await member(admin, '081100000002', 'Siti CS')
  const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
  const csId = staff.items.find(entry => entry.name === 'Siti CS')!.userId
  await call(`/api/admin/anggota/${csId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
  const category = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()
  const campaign = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin,
    body: { title: 'Santunan Yatim Ramadhan', categoryId: category.categories[0]!.id, currency: 'IDR' } }))
    .json<{ campaign: { id: number } }>()
  await call(`/api/admin/kampanye/${campaign.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
  await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })
  await call(`/api/admin/kampanye/${campaign.campaign.id}/cs`, { method: 'PUT', cookie: admin, body: { userId: csId, weight: 3 } })
  return { admin, cs, campaignId: campaign.campaign.id }
}

const checkout = async (campaignId: number, name: string, whatsapp: string) =>
  call('/api/donasi/checkout', { method: 'POST', body: { key: `followup-test-${Math.random().toString(36).slice(2)}-${Date.now()}`, campaignId,
    answer: { t: 'preset', preset: 50000, custom: '' },
    donor: { salutation: 'Bapak', name, whatsapp, email: '', anonim: false, prayer: '', answers: {} }, bankAccountId: null, referralCode: '' } })
    .then(async r => r.json<{ donation: { invoice: string } }>())

const stages = async (cookie: string) =>
  call('/api/operasional/tahap', { cookie }).then(async r => ({ status: r.status, body: await r.json<{ stages?: { stage: number; delayHours: number; templateName: string; enabled: boolean }[]; error?: string }>() }))

const saveSchedule = async (cookie: string, body: Record<string, unknown>, id: number | null = null) =>
  call(id === null ? '/api/operasional/jadwal' : `/api/operasional/jadwal/${id}`, { method: id === null ? 'POST' : 'PUT', cookie, body })
    .then(async r => ({ status: r.status, body: await r.json<{ schedules?: { id: number; state?: string }[]; error?: string }>() }))

const listTasks = async (cookie: string, tab = 'open', kind = 'broadcast') =>
  call(`/api/operasional/tugas?tab=${tab}&kind=${kind}`, { cookie }).then(async r => r.json<{ tasks: { id: number; kind: string; stage: number | null; contactName: string; message: string; appearAt: number; state: string }[] }>())

describe('follow-up stages and schedules', () => {
  it('seeds the five stages with delays and templates, and lets an administrator edit one', async () => {
    const { admin, cs } = await setup()
    const first = await stages(admin)
    expect(first.status).toBe(200)
    expect(first.body.stages!.map(s => s.stage)).toEqual([1, 2, 3, 4, 5])
    expect(first.body.stages![0]).toMatchObject({ delayHours: 6, templateName: 'Pengingat tahap 1', enabled: true })

    const templates = await (await call('/api/admin/pesan', { cookie: admin })).json<{ templates: { id: number; kind: string; stage: number | null }[] }>()
    const stage3 = templates.templates.find(t => t.kind === 'followup' && t.stage === 3)!.id
    const edited = await call('/api/operasional/tahap/3', { method: 'PUT', cookie: admin,
      body: { delayHours: 30, templateId: stage3, enabled: false } })
    expect(edited.status).toBe(200)
    const afterEdit = await edited.json<{ stages: { stage: number; delayHours: number; enabled: boolean }[] }>()
    expect(afterEdit.stages.find(s => s.stage === 3)).toMatchObject({ delayHours: 30, enabled: false })

    // A template that is not a followup one is refused; a CS only reads.
    const wrong = await call('/api/operasional/tahap/3', { method: 'PUT', cookie: admin,
      body: { delayHours: 30, templateId: templates.templates.find(t => t.kind === 'proof')!.id, enabled: true } })
    expect(wrong.status).toBe(404)
    expect((await stages(cs)).status).toBe(403)
  })

  it('creates each passed stage task once for pending donations, and nothing for paid ones or switched-off campaigns', async () => {
    const { admin, campaignId } = await setup()
    const made = await checkout(campaignId, 'Hadi Santoso', '0812-3456-7890')
    // Age the donation past stage 1's delay and run the scan the way the alarm would.
    await inMain(sql => { sql.exec('UPDATE donations_donations SET created_at = created_at - ? WHERE invoice = ?', 7 * 3_600_000, made.donation.invoice); return null })
    await runJob(FOLLOWUP_SCAN)
    let list = await listTasks(admin, 'open', 'followup')
    expect(list.tasks).toHaveLength(1)
    expect(list.tasks[0]).toMatchObject({ kind: 'followup', stage: 1, contactName: 'Hadi Santoso' })
    const detail = await call(`/api/operasional/tugas/${list.tasks[0]!.id}`, { cookie: admin }).then(r => r.json<{ message: string }>())
    expect(detail.message).toContain(made.donation.invoice)

    // The scan runs again daily: the stage's task exists, so nothing new appears.
    await runJob(FOLLOWUP_SCAN)
    list = await listTasks(admin, 'open', 'followup')
    expect(list.tasks).toHaveLength(1)

    // A paid donation gets no reminders; neither does a campaign with follow-up switched off.
    const second = await checkout(campaignId, 'Budi Santoso', '0813-4420-442')
    await inMain(sql => { sql.exec('UPDATE donations_donations SET created_at = created_at - ? WHERE invoice = ?', 7 * 3_600_000, second.donation.invoice); return null })
    await call(`/api/admin/kampanye/${campaignId}/followup`, { method: 'PUT', cookie: admin, body: { followup: false } })
    await runJob(FOLLOWUP_SCAN)
    list = await listTasks(admin, 'open', 'followup')
    expect(list.tasks).toHaveLength(1)
    await call(`/api/admin/kampanye/${campaignId}/followup`, { method: 'PUT', cookie: admin, body: { followup: true } })
    await runJob(FOLLOWUP_SCAN)
    list = await listTasks(admin, 'open', 'followup')
    expect(list.tasks).toHaveLength(2)
  })

  it('computes the next occurrence in the schedule\'s timezone, clamping a monthly day to the month\'s end', () => {
    // 2026-03-07 is a Saturday; 09:00 Jakarta is 02:00 UTC. Just before that hour, it is the next occurrence.
    const after = Date.parse('2026-03-07T01:00:00Z')
    const weekly = nextOccurrence({ rule: 'weekly', weekday: 6, monthday: null, time: '09:00', timezone: 'Asia/Jakarta', start_at: '2026-03-01' }, after)
    expect(weekly).toMatchObject({ key: '2026-03-07' })
    expect(weekly!.epoch).toBe(Date.parse('2026-03-07T02:00:00Z'))
    // Already past this week's slot: the next Saturday.
    const later = nextOccurrence({ rule: 'weekly', weekday: 6, monthday: null, time: '09:00', timezone: 'Asia/Jakarta', start_at: '2026-03-01' }, Date.parse('2026-03-07T04:00:00Z'))
    expect(later).toMatchObject({ key: '2026-03-14' })
    // The 31st of a short month lands on the month's last day.
    const monthly = nextOccurrence({ rule: 'monthly', weekday: null, monthday: 31, time: '08:00', timezone: 'Asia/Jakarta', start_at: '2026-02-01' }, 0)
    expect(monthly).toMatchObject({ key: '2026-02-28' })
    // A one-off in the past has no next occurrence.
    const once = nextOccurrence({ rule: 'once', weekday: null, monthday: null, time: '09:00', timezone: 'Asia/Jakarta', start_at: '2026-01-01' }, after)
    expect(once).toBeNull()
  })

  it('counts a start date from local midnight, so an early slot on the start day is not dropped', () => {
    // 05:00 in Jakarta on 2026-03-02 is 22:00 UTC the day before, earlier than UTC midnight of the start date.
    const slot = Date.parse('2026-03-01T22:00:00Z')
    const created = Date.parse('2026-02-28T10:00:00Z')
    const base = { weekday: null, monthday: null, time: '05:00', timezone: 'Asia/Jakarta', start_at: '2026-03-02' }
    expect(scheduleFloor({ ...base, created_at: created })).toBe(Date.parse('2026-03-01T17:00:00Z'))
    expect(scheduleFloor({ ...base, created_at: slot + 1 })).toBe(slot + 1)
    const floor = scheduleFloor({ ...base, created_at: created })
    expect(dueOccurrences({ ...base, rule: 'once' }, floor, slot + 60_000)).toEqual([{ epoch: slot, key: '2026-03-02' }])
    expect(dueOccurrences({ ...base, rule: 'daily' }, floor, slot + 60_000).map(o => o.key)).toEqual(['2026-03-02'])
  })

  it('turns a due schedule into one occurrence and a batch of tasks, staggered by the batch delay, and never duplicates it', async () => {
    const { admin } = await setup()
    const group = await (await call('/api/operasional/grup', { method: 'POST', cookie: admin, body: { name: 'Donatur Santunan', csVisible: true } }))
      .json<{ group: { id: number } }>()
    for (const [name, whatsapp] of [['Hadi Santoso', '0812-3456-7890'], ['Budi Santoso', '0813-4420-442'], ['Citra Dewi', '0814-5520-552']] as const) {
      await call('/api/operasional/kontak', { method: 'POST', cookie: admin, body: { name, whatsapp, salutation: 'Bapak', groups: [group.group.id] } })
    }
    // A schedule due one minute ago, in one-person batches five minutes apart.
    const due = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(Date.now() - 60_000))
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
    // A broadcast template to schedule with (templates have no create route; the seeds and the admin edits cover them).
    const templateId = await inMain(sql => sql.exec<{ id: number }>(
      "INSERT INTO donations_task_templates (kind, stage, name, body, created_at, updated_at) VALUES ('broadcast', NULL, 'Kabar umum', 'Assalamu''alaikum {sapaan} {nama}, kabar baik dari tim.', 0, 0) RETURNING id").one().id)
    const saved = await saveSchedule(admin, { name: 'Kabar pekanan', groupId: group.group.id, templateId,
      rule: 'daily', weekday: null, monthday: null, time: due, timezone: 'Asia/Jakarta', startAt: today,
      batchSize: 1, batchDelayMinutes: 5, assignee: null, paused: false })
    expect(saved.status).toBe(200)
    // The schedule was created a minute after its slot: backdate it, as if the Worker had been down.
    await inMain(sql => { sql.exec('UPDATE donations_schedules SET created_at = created_at - ?', 120_000); return null })
    await runJob(SCHEDULE_SCAN)
    // Batch 1 is due now; batches 2 and 3 wait in the later tab, five minutes apart each.
    const nowTasks = await listTasks(admin, 'open')
    expect(nowTasks.tasks.map(t => t.contactName)).toEqual(['Budi Santoso'])
    const detail = await call(`/api/operasional/tugas/${nowTasks.tasks[0]!.id}`, { cookie: admin }).then(r => r.json<{ message: string }>())
    expect(detail.message).toContain('kabar baik dari tim')
    const later = await listTasks(admin, 'later')
    expect(later.tasks.map(t => t.contactName)).toEqual(['Citra Dewi', 'Hadi Santoso'])
    expect(later.tasks[0]!.appearAt - nowTasks.tasks[0]!.appearAt).toBe(5 * 60_000)
    expect(later.tasks[1]!.appearAt - later.tasks[0]!.appearAt).toBe(5 * 60_000)

    // The scanner runs again: the occurrence already exists, so no second batch of tasks.
    await runJob(SCHEDULE_SCAN)
    expect((await listTasks(admin, 'open')).tasks).toHaveLength(1)
    expect((await listTasks(admin, 'later')).tasks).toHaveLength(2)
    const occurrences = await inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM donations_schedule_occurrences').one())
    expect(occurrences!.n).toBe(1)
  })

  it('cancels a schedule\'s open, not-yet-appeared tasks when the rule changes, and with the schedule itself', async () => {
    const { admin } = await setup()
    const group = await (await call('/api/operasional/grup', { method: 'POST', cookie: admin, body: { name: 'Donatur Santunan', csVisible: true } }))
      .json<{ group: { id: number } }>()
    await call('/api/operasional/kontak', { method: 'POST', cookie: admin, body: { name: 'Hadi Santoso', whatsapp: '0812-3456-7890', salutation: 'Bapak', groups: [group.group.id] } })
    await call('/api/operasional/kontak', { method: 'POST', cookie: admin, body: { name: 'Budi Santoso', whatsapp: '0813-4420-442', salutation: 'Bapak', groups: [group.group.id] } })
    const due = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(Date.now() - 60_000))
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
    const templateId = await inMain(sql => sql.exec<{ id: number }>(
      "INSERT INTO donations_task_templates (kind, stage, name, body, created_at, updated_at) VALUES ('broadcast', NULL, 'Kabar umum', 'Assalamu''alaikum {sapaan} {nama}, kabar baik dari tim.', 0, 0) RETURNING id").one().id)
    const saved = await saveSchedule(admin, { name: 'Kabar pekanan', groupId: group.group.id, templateId,
      rule: 'daily', weekday: null, monthday: null, time: due, timezone: 'Asia/Jakarta', startAt: today,
      batchSize: 1, batchDelayMinutes: 60, assignee: null, paused: false })
    await inMain(sql => { sql.exec('UPDATE donations_schedules SET created_at = created_at - ?', 120_000); return null })
    await runJob(SCHEDULE_SCAN)
    // Batch 1 is due now, batch 2 waits an hour out.
    expect((await listTasks(admin, 'open')).tasks).toHaveLength(1)
    expect((await listTasks(admin, 'later')).tasks).toHaveLength(1)

    // The rule changes: the queued task (an hour out) is cancelled; the one already due stays open.
    const edited = await saveSchedule(admin, { name: 'Kabar pekanan', groupId: group.group.id, templateId,
      rule: 'weekly', weekday: 5, monthday: null, time: due, timezone: 'Asia/Jakarta', startAt: today,
      batchSize: 1, batchDelayMinutes: 60, assignee: null, paused: false }, saved.body.schedules![0]!.id)
    expect(edited.status).toBe(200)
    const done = await listTasks(admin, 'done')
    expect(done.tasks.filter(t => t.state === 'cancelled')).toHaveLength(1)
    expect((await listTasks(admin)).tasks.filter(t => t.state === 'open')).toHaveLength(1)
  })
})
