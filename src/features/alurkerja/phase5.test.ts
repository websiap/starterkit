import { env as workerEnv, exports } from 'cloudflare:workers'
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Envelope, SmtpSession } from '@/features/mail/smtp'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { FormFieldWidgetV1, MyWorkPayload, NotificationsPayload, OrgMembership, RunDetail, WorkflowDetail, WorkflowTaskV1, WorkflowWidgetV1 } from './contract'
import { webhookUrl, type NewLink, type Schedule, type ScheduleRule, type ShareLink, type Webhook, type WebhookDelivery } from './contract-automation'
import { nextOccurrence, zonedToUtcMs } from './dates'
import { hashToken, hmacHex } from './crypto'
import { runAlarm } from './scheduler'

type Account = { id: number; cookie: string }
const TZ = 'Asia/Jakarta'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

let admin: Account
beforeEach(async () => {
  const { cookie, user } = await bootstrapAdmin()
  admin = { id: user.id, cookie }
})

const db = () => database(workerEnv)
const stub = () => workerEnv.DB.get(workerEnv.DB.idFromName('main'))
const inDb = <T>(run: (sql: SqlStorage, storage: DurableObjectStorage) => T | Promise<T>) => runInDurableObject(stub(), (_i, state) => run(state.storage.sql, state.storage))

type Sent = { url: string; headers: Record<string, string>; body: string }
/** Runs the alarm as if it were `at`, with a fake receiver of webhooks and a fake mail server. */
async function tick(at: number, answer: (sent: Sent) => Response | Error = () => new Response('ok')) {
  const hooks: Sent[] = []
  const mails: Envelope[] = []
  const lock = { held: false, heldWhileSending: false }
  await runInDurableObject(stub(), (_i, state) => runAlarm({
    sql: state.storage.sql, storage: state.storage, state, env: workerEnv,
    write: async (work) => { lock.held = true; try { return await work() } finally { lock.held = false } },
  }, {
    clock: () => at,
    fetcher: async (url, init) => {
      lock.heldWhileSending ||= lock.held
      const sent = { url, headers: init.headers as Record<string, string>, body: String(init.body) }
      hooks.push(sent)
      const result = answer(sent)
      if (result instanceof Error) throw result
      return result
    },
    transport: async (): Promise<SmtpSession> => ({ send: async (envelope) => { mails.push(envelope); return '250 ok' }, close: async () => {} }),
  }))
  return { hooks, mails, lock }
}
const alarmAt = () => inDb((_sql, storage) => storage.getAlarm())

async function member(username: string, orgRole: 'builder' | 'user' | 'guest' = 'user'): Promise<Account> {
  const cookie = await accountSession(admin.cookie, username, 'member')
  const { userId } = await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()
  await call(`/api/admin/alurkerja/members/${userId}`, { method: 'PATCH', cookie: admin.cookie, body: { orgRole } })
  return { id: userId, cookie }
}

async function api<T>(who: Account, method: string, path: string, body?: unknown, status?: number): Promise<T> {
  const res = await call(path.startsWith('/api') ? path : `/api/alurkerja${path}`, { method, cookie: who.cookie, ...(body === undefined ? {} : { body }) })
  const data = await res.json()
  if (status === undefined ? !res.ok : res.status !== status) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`)
  return data as T
}
const refused = async (who: Account, method: string, path: string, body?: unknown) => {
  const res = await call(`/api/alurkerja${path}`, { method, cookie: who.cookie, ...(body === undefined ? {} : { body }) })
  return { status: res.status, error: (await res.json<{ error: string }>()).error }
}

const field = (key: string, extra: Partial<FormFieldWidgetV1> = {}): FormFieldWidgetV1 => ({ kind: 'field', type: 'short_text', key, label: key, ...extra })
const task = (key: string, widgets: WorkflowWidgetV1[] = [], extra: Partial<WorkflowTaskV1> = {}): WorkflowTaskV1 =>
  ({ key, title: `Tugas ${key}`, kind: 'task', isStop: false, widgets, ...extra })

async function publish(who: Account, tasks: WorkflowTaskV1[], extra: Record<string, unknown> = {}, title = 'Keluhan'): Promise<number> {
  const wf = await api<WorkflowDetail>(who, 'POST', '/workflows', {
    title, scope: 'org', draft: { schemaVersion: 1, roleSlots: [], runDueRule: null, tasks, rules: [], ...extra },
  })
  await api(who, 'POST', `/workflows/${wf.id}/publish`)
  return wf.id
}
const start = async (who: Account, workflowId: number, now?: number, initialValues?: RunDetail['values']) => {
  const run = await db().alurkerjaStartRun(who.id, { workflowId, title: 'Uji', roleMap: {}, initialValues }, now)
  if (!run.ok) throw new Error(run.error)
  return run.data as RunDetail
}
const notices = async (who: Account) => (await api<NotificationsPayload>(who, 'GET', '/notifications')).items.map((n) => n.title)

const rule = (extra: Partial<ScheduleRule> = {}): ScheduleRule => ({ unit: 'day', every: 1, weekdays: [], monthDay: 1, time: '08:00', startDate: '2026-01-01', ...extra })

/** Turns outgoing mail on. The password is really encrypted: the alarm reads it. */
const mailOn = () => inDb(async (sql) => {
  const values = { 'mail.enabled': true, 'mail.host': 'smtp.kantor.id', 'mail.fromAddress': 'noreply@kantor.id' }
  for (const [key, value] of Object.entries(values)) putSetting(sql, key, value, null)
  putSetting(sql, 'mail.password', await encryptSecret(workerEnv.SETTINGS_KEY, 'mail.password', 'x'), null)
})
const outbox = () => inDb((sql) => sql.exec<{ to_address: string; subject: string; text_body: string }>('SELECT to_address, subject, text_body FROM mail_outbox ORDER BY id').toArray())

// --- Schedules ---

describe('schedule rules', () => {
  const local = (y: number, m: number, d: number, h = 8) => zonedToUtcMs(y, m, d, h, 0, 0, TZ)

  it('finds the next time per day, week, and month in the organization timezone', () => {
    const wed = local(2026, 12, 23, 9)
    expect(nextOccurrence(rule(), wed, TZ)).toBe(local(2026, 12, 24))
    expect(nextOccurrence(rule(), local(2026, 12, 23, 7), TZ)).toBe(local(2026, 12, 23))
    expect(nextOccurrence(rule({ every: 3, startDate: '2026-12-22' }), wed, TZ)).toBe(local(2026, 12, 25))
    // Monday and Friday; every second week counted from the week of the start date.
    expect(nextOccurrence(rule({ unit: 'week', weekdays: [1, 5] }), wed, TZ)).toBe(local(2026, 12, 25))
    expect(nextOccurrence(rule({ unit: 'week', weekdays: [1], every: 2, startDate: '2026-12-23' }), wed, TZ)).toBe(local(2027, 1, 4))
    // A month without the day uses its last one.
    expect(nextOccurrence(rule({ unit: 'month', monthDay: 31 }), local(2027, 1, 31, 9), TZ)).toBe(local(2027, 2, 28))
    expect(nextOccurrence(rule({ unit: 'month', monthDay: 1, every: 24, startDate: '2026-12-05' }), wed, TZ)).toBe(local(2028, 12, 1))
    expect(nextOccurrence(rule({ startDate: '2027-03-01' }), wed, TZ)).toBe(local(2027, 3, 1))
  })
})

describe('TC-14: one alarm for schedules, webhooks, reminders, and mail', () => {
  it('starts a scheduled run once, also after missed times, and plans the next one', async () => {
    const workflowId = await publish(admin, [task('a', [field('nama')])], {}, 'Cek harian')
    const schedule = await api<Schedule>(admin, 'POST', '/schedules', { workflowId, title: 'Cek {{tanggal}}', rule: rule(), active: true })
    expect(schedule.nextRunAt).toBeGreaterThan(Date.now())
    expect(await alarmAt()).toBe(schedule.nextRunAt)

    // Three days without the alarm: one run, not three.
    const late = schedule.nextRunAt! + 3 * DAY + HOUR
    await tick(late)
    const runs = await api<RunDetail[]>(admin, 'GET', '/runs')
    expect(runs).toHaveLength(1)
    expect(runs[0]!.title).toMatch(/^Cek \d\d\/\d\d\/\d{4}$/)
    const [after] = await api<Schedule[]>(admin, 'GET', '/schedules')
    expect(after).toMatchObject({ lastRunId: runs[0]!.id, lastError: null, nextRunAt: schedule.nextRunAt! + 4 * DAY })
    expect(await alarmAt()).toBe(after!.nextRunAt)
    expect(await notices(admin)).toContain(`Anda ditugaskan pada eksekusi "${runs[0]!.title}"`)

    await api(admin, 'PUT', `/schedules/${schedule.id}`, { workflowId, title: '', rule: rule(), active: false })
    expect(await alarmAt()).toBeNull()
  })

  it('records a refused start and goes on', async () => {
    const workflowId = await publish(admin, [task('a')])
    const schedule = await api<Schedule>(admin, 'POST', '/schedules', { workflowId, title: '', rule: rule(), active: true })
    await api(admin, 'PATCH', `/workflows/${workflowId}`, { archived: true })
    await tick(schedule.nextRunAt!)
    const [after] = await api<Schedule[]>(admin, 'GET', '/schedules')
    expect(after).toMatchObject({ lastError: 'Alur kerja sudah diarsipkan.', nextRunAt: schedule.nextRunAt! + DAY })
    expect((await notices(admin))[0]).toContain('gagal dijalankan')
  })

  it('lets only admins and builders manage schedules, and follows a new timezone', async () => {
    const workflowId = await publish(admin, [task('a')])
    const [rina, budi] = [await member('rina'), await member('budi', 'builder')]
    const body = { workflowId, title: '', rule: rule(), active: true }
    expect((await refused(rina, 'POST', '/schedules', body)).status).toBe(403)
    expect((await refused(rina, 'GET', '/schedules')).status).toBe(403)
    const schedule = await api<Schedule>(budi, 'POST', '/schedules', body)
    expect((await refused(rina, 'DELETE', `/schedules/${schedule.id}`)).status).toBe(403)
    const secret = await publish(admin, [task('a')], {}, 'Rahasia')
    await inDb((sql) => { sql.exec("UPDATE ak_workflows SET scope = 'private' WHERE id = ?", secret) })
    const hidden = await api<Schedule>(admin, 'POST', '/schedules', { ...body, workflowId: secret })
    expect((await api<Schedule[]>(budi, 'GET', '/schedules')).map((s) => s.id)).toEqual([schedule.id])
    expect((await refused(budi, 'DELETE', `/schedules/${hidden.id}`)).status).toBe(404)

    await api(admin, 'PUT', '/api/admin/settings/alurkerja', { changes: { 'alurkerja.timezone': 'UTC' } })
    const moved = (await api<Schedule[]>(budi, 'GET', '/schedules'))[0]!
    expect(new Date(moved.nextRunAt!).getUTCHours()).toBe(8)
  })

  it('signs webhooks, retries them at most three times outside the lock, and gives up', async () => {
    const workflowId = await publish(admin, [task('a', [field('rahasia')]), task('b')])
    const { webhook, secret } = await api<{ webhook: Webhook; secret: string }>(admin, 'POST', '/api/admin/alurkerja/webhooks', {
      name: 'ERP', url: 'https://erp.example.com/hook', events: ['run.started', 'task.completed'],
    })
    expect(JSON.stringify(await api(admin, 'GET', '/api/admin/alurkerja/webhooks'))).not.toContain(secret)
    const now = Date.now() + DAY
    const run = await start(admin, workflowId, now, { rahasia: 'nilai-rahasia' })
    expect(await alarmAt()).toBe(now)

    const first = await tick(now, () => new Response('no', { status: 500 }))
    expect(first.hooks).toHaveLength(1)
    expect(first.lock.heldWhileSending).toBe(false)
    const { headers, body, url } = first.hooks[0]!
    expect(url).toBe('https://erp.example.com/hook')
    expect(headers['X-AlurKerja-Signature']).toBe(`sha256=${await hmacHex(secret, `${headers['X-AlurKerja-Timestamp']}.${body}`)}`)
    expect(JSON.parse(body)).toMatchObject({ event: 'run.started', run: { id: run.id, title: 'Uji' }, task: null, actor: { id: admin.id } })
    expect(body).not.toContain('nilai-rahasia')

    const deliveries = () => api<WebhookDelivery[]>(admin, 'GET', `/api/admin/alurkerja/webhooks/${webhook.id}`)
    expect((await deliveries())[0]).toMatchObject({ status: 'pending', attempts: 1, responseStatus: 500, nextAttemptAt: now + MINUTE })
    expect((await tick(now + MINUTE - 1)).hooks).toHaveLength(0)
    expect((await tick(now + MINUTE, () => new Error('connection refused'))).hooks).toHaveLength(1)
    expect((await tick(now + 6 * MINUTE, () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1' } }))).hooks).toHaveLength(1)
    expect((await tick(now + 36 * MINUTE, () => new Response('no', { status: 500 }))).hooks).toHaveLength(1)
    expect((await deliveries())[0]).toMatchObject({ status: 'failed', attempts: 4, nextAttemptAt: null })
    expect((await tick(now + DAY)).hooks).toHaveLength(0)

    // Kept 30 days.
    await tick(now + 30 * DAY)
    expect(await deliveries()).toEqual([])
  })

  it('sends each event once and only to webhooks that want it', async () => {
    const workflowId = await publish(admin, [task('a')])
    const add = (events: string[]) => api<{ webhook: Webhook }>(admin, 'POST', '/api/admin/alurkerja/webhooks', { name: events[0], url: `https://${events[0]}.example.com`, events })
    await add(['run.completed'])
    const { webhook: tasks } = await add(['task.completed'])
    const now = Date.now() + DAY
    const run = await start(admin, workflowId, now)
    await db().alurkerjaCompleteTask(admin.id, run.id, 'a', now)
    const { hooks } = await tick(now)
    expect(hooks.map((h) => h.headers['X-AlurKerja-Event']).sort()).toEqual(['run.completed', 'task.completed'])
    expect((await tick(now)).hooks).toHaveLength(0)

    // A test delivery also goes to a webhook that is off; real events do not.
    await api(admin, 'PUT', `/api/admin/alurkerja/webhooks/${tasks.id}`, { name: 'mati', url: tasks.url, events: tasks.events, active: false })
    await db().alurkerjaPingWebhook(tasks.id, now)
    const second = await start(admin, workflowId, now)
    await db().alurkerjaCompleteTask(admin.id, second.id, 'a', now)
    expect((await tick(now)).hooks.map((h) => h.headers['X-AlurKerja-Event']).sort()).toEqual(['ping', 'run.completed'])
  })

  it('refuses webhook addresses that are not public https', async () => {
    for (const url of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1', 'https://0x7f.1', 'https://[::1]/', 'https://10.0.0.5', 'https://db.internal', 'https://a:b@example.com', 'https://intranet']) {
      expect(webhookUrl(url), url).toBeNull()
    }
    expect(webhookUrl('https://hooks.example.com/a?b=1')).toBe('https://hooks.example.com/a?b=1')
    const rina = await member('rina')
    expect((await call('/api/admin/alurkerja/webhooks', { cookie: rina.cookie })).status).toBe(403)
    expect((await call('/api/admin/alurkerja/api-keys', { cookie: rina.cookie })).status).toBe(403)
  })

  it('drains the mail outbox, scheduled at nextMailDue, with the real alarm', async () => {
    const mail: WorkflowWidgetV1 = { kind: 'content', type: 'send_email', key: 'm', to: '{{surel}}, arsip@kantor.id', subject: 'Halo {{nama}}', body: 'Keluhan {{nama}} diterima.', trigger: 'on_complete' }
    const workflowId = await publish(admin, [task('a', [field('nama'), field('surel', { type: 'email' }), mail])])
    await mailOn()
    const now = Date.now() + DAY
    const run = await start(admin, workflowId, now, { nama: 'Siti', surel: 'siti@example.com' })
    await db().alurkerjaCompleteTask(admin.id, run.id, 'a', now)
    expect((await outbox()).map((m) => [m.to_address, m.subject])).toEqual([['siti@example.com', 'Halo Siti'], ['arsip@kantor.id', 'Halo Siti']])
    expect(await alarmAt()).toBe(now)
    expect((await api<RunDetail>(admin, 'GET', `/runs/${run.id}`)).emails).toMatchObject({ m: { recipients: 2, status: 'pending' } })

    const { mails } = await tick(now)
    expect(mails.map((m) => m.to)).toEqual(['siti@example.com', 'arsip@kantor.id'])
    expect((await api<RunDetail>(admin, 'GET', `/runs/${run.id}`)).emails).toMatchObject({ m: { status: 'sent' } })

    // The plugin's `alarm` hook itself runs without anything due.
    await inDb((_sql, storage) => storage.setAlarm(Date.now() + HOUR))
    expect(await runDurableObjectAlarm(stub())).toBe(true)
  })
})

// --- Reminders and snooze ---

describe('reminders and snooze', () => {
  const due = { anchor: 'run_start' as const, offsetValue: 3, offsetUnit: 'days' as const }

  it('tells assignees a day before and once when overdue, never twice', async () => {
    const rina = await member('rina')
    const workflowId = await publish(admin, [task('a', [], { dueRule: due, defaultAssignees: [{ type: 'user', id: rina.id }] })])
    const run = await start(admin, workflowId)
    const dueAt = run.taskRuns[0]!.dueAt!
    expect(await alarmAt()).toBe(dueAt - DAY)
    await tick(dueAt - DAY)
    await tick(dueAt - DAY + HOUR)
    expect((await notices(rina)).filter((n) => n.includes('segera jatuh tempo'))).toHaveLength(1)
    expect(await alarmAt()).toBe(dueAt)
    await tick(dueAt)
    await tick(dueAt + DAY)
    expect((await notices(rina)).filter((n) => n.includes('melewati tenggat'))).toHaveLength(1)
    expect(await alarmAt()).toBeNull()
  })

  it('sends only the overdue notice when the alarm comes late, and none for finished tasks', async () => {
    const workflowId = await publish(admin, [task('a', [], { dueRule: due }), task('b', [], { dueRule: due })])
    const run = await start(admin, workflowId)
    await api(admin, 'POST', `/runs/${run.id}/tasks/a/complete`)
    await tick(run.taskRuns[0]!.dueAt! + HOUR)
    const about = (await notices(admin)).filter((n) => n.startsWith('Tugas'))
    expect(about).toEqual(['Tugas "Tugas b" melewati tenggat pada "Uji"'])
  })

  it('keeps the name of a restricted task from assignees who may not see it', async () => {
    const [rina, nadia] = [await member('rina'), await member('nadia')]
    const workflowId = await publish(admin, [task('a', [], {
      dueRule: due, defaultAssignees: [{ type: 'user', id: rina.id }, { type: 'user', id: nadia.id }],
      permissions: { mode: 'restricted', allow: [{ type: 'user', id: nadia.id }] },
    })])
    const run = await start(admin, workflowId)
    await tick(run.taskRuns[0]!.dueAt!)
    expect((await notices(nadia)).some((n) => n.includes('melewati tenggat'))).toBe(true)
    expect((await notices(rina)).some((n) => n.includes('Tugas a'))).toBe(false)
  })

  it('holds the notices of a snoozed task until that morning', async () => {
    const rina = await member('rina')
    const workflowId = await publish(admin, [task('a', [], { dueRule: due, permissions: { mode: 'assignees_only' } })])
    const run = await start(admin, workflowId)
    const dueAt = run.taskRuns[0]!.dueAt!
    const day = new Date(dueAt + 5 * DAY).toISOString().slice(0, 10)
    const path = `/runs/${run.id}/tasks/a/snooze`
    expect((await refused(rina, 'POST', path, { date: day })).status).toBe(404)
    expect((await refused(admin, 'POST', path, { date: '2020-01-01' })).status).toBe(400)
    expect((await refused(admin, 'POST', path, { date: '2026-02-31' })).status).toBe(400)
    const snoozed = (await api<RunDetail>(admin, 'POST', path, { date: day })).taskRuns[0]!.snoozedUntil!
    expect((await api<MyWorkPayload>(admin, 'GET', '/my-work')).taskRuns[0]!.snoozedUntil).toBe(snoozed)
    await tick(dueAt)
    expect((await notices(admin)).filter((n) => n.startsWith('Tugas'))).toEqual([])
    expect(await alarmAt()).toBe(snoozed)
    await tick(snoozed)
    expect((await notices(admin)).filter((n) => /^(Tugas|Penundaan)/.test(n))).toEqual(['Penundaan tugas "Tugas a" berakhir pada "Uji"'])
    expect((await api<MyWorkPayload>(admin, 'GET', '/my-work')).taskRuns[0]!.snoozedUntil).toBeNull()
  })

  it('reminds of personal tasks and page reviews, and obeys the setting', async () => {
    await api(admin, 'PUT', '/api/admin/settings/alurkerja', { changes: { 'alurkerja.reminderHours': 0 } })
    const day = new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10)
    const personal = await api<{ id: number; dueAt: number }>(admin, 'POST', '/tasks', { title: 'Bayar pajak', dueDate: day })
    expect(await alarmAt()).toBe(personal.dueAt)
    await tick(personal.dueAt)
    expect(await notices(admin)).toEqual(['Tugas "Bayar pajak" melewati tenggat'])
    const later = new Date(Date.now() + 9 * DAY).toISOString().slice(0, 10)
    const snoozed = await api<{ snoozedUntil: number }>(admin, 'PATCH', `/tasks/${personal.id}`, { snoozeDate: later })
    expect(await alarmAt()).toBe(snoozed.snoozedUntil)
    expect((await api<{ snoozedUntil: number | null }>(admin, 'PATCH', `/tasks/${personal.id}`, { status: 'completed' })).snoozedUntil).toBeNull()

    const page = await api<{ id: number }>(admin, 'POST', '/pages', { title: 'SOP Kas', scope: 'org', content: { type: 'doc', content: [] }, reviewCycleDays: 30 })
    await api(admin, 'POST', `/pages/${page.id}/publish`)
    const reviewAt = (await alarmAt())!
    await tick(reviewAt)
    await tick(reviewAt + DAY)
    expect((await notices(admin)).filter((n) => n.includes('SOP Kas'))).toHaveLength(1)
  })
})

// --- Public links ---

const form = async (url: string, fields: Record<string, string | string[]> | null = null, ip = '203.0.113.9') => {
  const body = new URLSearchParams()
  for (const [key, value] of Object.entries(fields ?? {})) for (const part of [value].flat()) body.append(key, part)
  const text = body.toString()
  const res = await exports.default.fetch(new Request(url, fields === null ? { headers: { 'CF-Connecting-IP': ip } } : {
    method: 'POST', redirect: 'manual', body: text,
    headers: { 'CF-Connecting-IP': ip, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': String(text.length) },
  }))
  return { status: res.status, headers: res.headers, html: await res.text() }
}
const link = (who: Account, body: Record<string, unknown>) => api<NewLink>(who, 'POST', '/links', body)

describe('TC-15: public links', () => {
  const complaint = () => publish(admin, [
    task('isi', [
      field('nama', { label: 'Nama', required: true }),
      field('jenis', { type: 'dropdown', label: 'Jenis', options: ['Barang', 'Layanan'] }),
      field('nomor', { label: 'Nomor pesanan', required: true }),
      field('kanal', { type: 'multi_choice', label: 'Kanal', options: ['WA', 'Email'] }),
      field('internal', { type: 'hidden', label: 'Internal', defaultValue: 'zqx-dalam' }),
    ]),
    task('zqx', [field('zqx_biaya', { label: 'ZQX biaya', defaultValue: 'zqx-5000' })], { title: 'ZQX hitung biaya' }),
  ], {
    rules: [{ id: 'r', match: 'all', conditions: [{ fieldKey: 'jenis', op: 'is', value: 'Barang' }], actions: [{ effect: 'show', targetType: 'field', targetKey: 'nomor' }] }],
  })

  it('starts a run from an anonymous request with a valid token and shows only the fields of the form', async () => {
    const { url, link: made } = await link(admin, { kind: 'form', workflowId: await complaint(), label: 'Form keluhan' })
    expect(url).toMatch(new RegExp(`^${ORIGIN}/f/[0-9a-f]{64}$`))
    const token = url.split('/').at(-1)!
    await inDb(async (sql) => {
      expect(sql.exec<{ token_hash: string }>('SELECT token_hash FROM ak_share_links').one().token_hash).toBe(await hashToken(token))
    })

    const page = await form(url)
    expect(page.status).toBe(200)
    expect(page.headers.get('X-Robots-Tag')).toContain('noindex')
    expect(page.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(page.html).toContain('Form keluhan')
    expect(page.html).not.toMatch(/zqx|Nomor pesanan/i)

    // The rule shows another field: it is asked for before anything is saved.
    const asked = await form(url, { _shown: 'nama,jenis,kanal', nama: 'Budi <b>', jenis: 'Barang', kanal: ['WA', 'Email'] })
    expect(asked.status).toBe(400)
    expect(asked.html).toContain('Nomor pesanan')
    expect(asked.html).toContain('value="Budi &lt;b&gt;"')
    expect(await api<RunDetail[]>(admin, 'GET', '/runs')).toEqual([])

    const sent = await form(url, { _shown: 'nama,jenis,nomor,kanal', nama: 'Budi', jenis: 'Barang', nomor: 'A-1', kanal: ['WA', 'Email'], zqx_biaya: 'diubah', internal: 'diubah' })
    expect(sent.status).toBe(303)
    expect((await form(new URL(sent.headers.get('Location')!, url).href)).html).toContain('sudah terkirim')

    const [run] = await api<RunDetail[]>(admin, 'GET', '/runs')
    const detail = await api<RunDetail>(admin, 'GET', `/runs/${run!.id}`)
    expect(detail.title).toBe('Form keluhan #1')
    expect(detail.values).toEqual({ nama: 'Budi', jenis: 'Barang', nomor: 'A-1', kanal: ['WA', 'Email'], internal: 'zqx-dalam', zqx_biaya: 'zqx-5000' })
    expect(detail.taskRuns.map((t) => [t.status, t.completedBy])).toEqual([['completed', null], ['pending', null]])
    expect((await api<ShareLink[]>(admin, 'GET', '/links')).find((l) => l.id === made.id)).toMatchObject({ useCount: 1 })
    expect((await notices(admin)).length).toBe(1)
  })

  it('says what is missing and drops the values of hidden fields', async () => {
    const { url } = await link(admin, { kind: 'form', workflowId: await complaint() })
    expect((await form(url, { _shown: 'nama,jenis,kanal', nama: ' ' })).html).toContain('&quot;Nama&quot; wajib diisi.')
    expect((await form(url, { _shown: 'nama,jenis,kanal', nama: 'A', jenis: 'Lain' })).html).toContain('tidak tersedia')
    expect((await form(url, { _shown: 'nama,jenis,kanal', nama: 'A', jenis: 'Layanan', nomor: 'selundupan' })).status).toBe(303)
    const [run] = await api<RunDetail[]>(admin, 'GET', '/runs')
    expect((await api<RunDetail>(admin, 'GET', `/runs/${run!.id}`)).values.nomor).toBeUndefined()
  })

  it('refuses unknown, revoked, and expired tokens, and links of accounts that lost access', async () => {
    const workflowId = await complaint()
    const budi = await member('budi', 'builder')
    const fields = { _shown: 'nama,jenis,kanal', nama: 'A' }
    expect((await form(`${ORIGIN}/f/${'0'.repeat(64)}`)).status).toBe(404)
    expect((await form(`${ORIGIN}/f/${'0'.repeat(64)}`, fields)).status).toBe(404)

    const revoked = await link(admin, { kind: 'form', workflowId })
    await api(admin, 'DELETE', `/links/${revoked.link.id}`)
    expect((await form(revoked.url)).status).toBe(404)
    expect((await form(revoked.url, fields)).status).toBe(404)

    const expired = await link(admin, { kind: 'form', workflowId, expiresOn: new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10) })
    expect((await form(expired.url)).status).toBe(200)
    await inDb((sql) => { sql.exec('UPDATE ak_share_links SET expires_at = ? WHERE id = ?', Date.now() - 1, expired.link.id) })
    expect((await form(expired.url, fields)).status).toBe(404)

    const his = await link(budi, { kind: 'form', workflowId })
    expect((await form(his.url)).status).toBe(200)
    await api(admin, 'PATCH', `/api/admin/alurkerja/members/${budi.id}`, { orgRole: 'guest' })
    expect((await form(his.url, fields)).status).toBe(404)
    expect(await api<RunDetail[]>(admin, 'GET', '/runs')).toEqual([])
  })

  it('limits how often one address may send', async () => {
    const { url } = await link(admin, { kind: 'form', workflowId: await complaint() })
    const fields = { _shown: 'nama,jenis,kanal', nama: '' }
    for (let i = 0; i < 20; i++) expect((await form(url, fields)).status).toBe(400)
    const blocked = await form(url, { ...fields, nama: 'A' })
    expect(blocked.status).toBe(429)
    expect(blocked.html).toContain('Terlalu banyak permintaan. Coba lagi beberapa saat.')
    expect((await form(url, { ...fields, nama: 'A' }, '198.51.100.7')).status).toBe(303)
  })

  it('needs a builder and a task a stranger can fill in', async () => {
    const rina = await member('rina')
    const workflowId = await complaint()
    expect((await refused(rina, 'POST', '/links', { kind: 'form', workflowId })).status).toBe(403)
    expect((await refused(rina, 'GET', '/links')).status).toBe(403)
    const closed = await publish(admin, [task('a', [field('x')], { permissions: { mode: 'restricted', allow: [{ type: 'user', id: admin.id }] } }), task('b', [field('f', { type: 'file_upload' })])])
    expect(await refused(admin, 'POST', '/links', { kind: 'form', workflowId: closed })).toMatchObject({ status: 400 })
  })

  it('lets a stranger complete one task of a run, once', async () => {
    const rina = await member('rina')
    const workflowId = await publish(admin, [
      task('dalam', [field('zqx_dalam', { defaultValue: 'zqx' })], { isStop: true }),
      task('luar', [field('alamat', { label: 'Alamat', required: true })]),
      task('batas', [field('y')], { permissions: { mode: 'restricted', allow: [{ type: 'user', id: admin.id }] } }),
    ])
    const run = await start(admin, workflowId, undefined, { alamat: 'Jalan A' })
    expect((await refused(rina, 'POST', '/links', { kind: 'task', runId: run.id, taskKey: 'luar' })).status).toBe(404)
    expect((await refused(admin, 'POST', '/links', { kind: 'task', runId: run.id, taskKey: 'batas' })).status).toBe(400)
    const { url } = await link(admin, { kind: 'task', runId: run.id, taskKey: 'luar' })
    expect((await api<ShareLink[]>(admin, 'GET', `/links?runId=${run.id}`)).length).toBe(1)
    expect(await api<ShareLink[]>(admin, 'GET', '/links')).toEqual([])

    const page = await form(url)
    expect(page.html).toContain('value="Jalan A"')
    expect(page.html).not.toMatch(/zqx/i)
    // Refused as a whole: the value is not saved either.
    const blocked = await form(url, { _shown: 'alamat', alamat: 'Jalan B' })
    expect(blocked.html).toContain('Selesaikan tugas penghenti')
    expect((await api<RunDetail>(admin, 'GET', `/runs/${run.id}`)).values.alamat).toBe('Jalan A')

    await api(admin, 'POST', `/runs/${run.id}/tasks/dalam/complete`)
    expect((await form(url, { _shown: 'alamat', alamat: 'Jalan B' })).status).toBe(303)
    const after = await api<RunDetail>(admin, 'GET', `/runs/${run.id}`)
    expect(after.values.alamat).toBe('Jalan B')
    expect(after.taskRuns[1]).toMatchObject({ status: 'completed', completedBy: null })
    expect((await form(url)).html).toContain('Tugas ini sudah selesai')
    await form(url, { _shown: 'alamat', alamat: 'Jalan C' })
    expect((await api<RunDetail>(admin, 'GET', `/runs/${run.id}`)).values.alamat).toBe('Jalan B')
  })

  it('starts a run from an incoming trigger', async () => {
    const { url } = await link(admin, { kind: 'hook', workflowId: await complaint() })
    const post = (body: string, target = url) => exports.default.fetch(new Request(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }))
    const res = await post(JSON.stringify({ title: 'Dari toko', values: { nama: 'Citra', asing: 1 } }))
    expect(res.status).toBe(201)
    const { runId } = await res.json<{ runId: number }>()
    expect(await api<RunDetail>(admin, 'GET', `/runs/${runId}`)).toMatchObject({ title: 'Dari toko', values: { nama: 'Citra' } })
    expect((await post(JSON.stringify({ nama: 'Doni' }))).status).toBe(201)
    expect((await post('bukan json')).status).toBe(400)
    expect((await post(JSON.stringify({ jenis: 'Lain' }))).status).toBe(400)
    expect((await post('{}', `${ORIGIN}/api/v1/hooks/salah`)).status).toBe(404)
    // A hook token opens no form, nor the other way around.
    expect((await form(url.replace('/api/v1/hooks/', '/f/'))).status).toBe(404)
    await inDb((sql) => { sql.exec('UPDATE ak_rate_limits SET count = 60') })
    const limited = await post('{}')
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ error: 'Terlalu banyak permintaan. Coba lagi beberapa saat.' })
  })
})

// --- Run Multiple ---

describe('Run Multiple', () => {
  it('checks every row first, then starts the runs in the background', async () => {
    const rina = await member('rina')
    const workflowId = await publish(admin, [task('a', [field('nama'), field('usia', { type: 'numbers' }), field('kanal', { type: 'multi_choice', options: ['WA', 'Email'] })], { defaultAssignees: [{ type: 'user', id: rina.id }] })], {}, 'Onboarding')
    const rows = Array.from({ length: 23 }, (_, i) => ({ _title: `Orang ${i + 1}`, nama: `N${i + 1}`, usia: String(20 + i), kanal: 'WA; Email' }))
    const wrong = [...rows.slice(0, 1), { nama: 'X', usia: 'dua' }]
    expect(await api(admin, 'POST', '/runs/batch?preview=1', { workflowId, rows: wrong })).toEqual([{ row: 1, field: 'usia', message: 'Nilai "usia" harus berupa angka.' }])
    expect((await refused(admin, 'POST', '/runs/batch', { workflowId, rows: wrong })).status).toBe(400)
    const guest = await member('tamu', 'guest')
    expect((await refused(guest, 'POST', '/runs/batch', { workflowId, rows })).status).toBe(403)

    const now = Date.now() + DAY
    expect(await db().alurkerjaStartBatch(admin.id, { workflowId, roleMap: {}, rows }, now)).toMatchObject({ ok: true, data: { queued: 23 } })
    await tick(now)
    const runs = await api<RunDetail[]>(admin, 'GET', '/runs')
    expect(runs).toHaveLength(23)
    expect((await api<RunDetail>(admin, 'GET', `/runs/${runs.find((r) => r.title === 'Orang 7')!.id}`)).values).toEqual({ nama: 'N7', usia: 26, kanal: ['WA', 'Email'] })
    expect(await notices(admin)).toEqual(['23 eksekusi "Onboarding" selesai dibuat'])
    expect(await notices(rina)).toEqual(['Anda ditugaskan pada 23 eksekusi baru "Onboarding"'])
    expect(await alarmAt()).toBeNull()
  })
})

// --- Email widget ---

describe('Send Email widget', () => {
  const mail = (extra: Record<string, unknown> = {}): WorkflowWidgetV1 =>
    ({ kind: 'content', type: 'send_email', key: 'm', to: 'tim@kantor.id', subject: 'Gaji {{gaji}}', body: 'Nama {{nama}}, gaji {{gaji}}', trigger: 'manual', ...extra }) as WorkflowWidgetV1

  it('sends by hand to those who may complete the task, without values the sender may not see', async () => {
    const [rina, budi] = [await member('rina'), await member('budi', 'builder')]
    const workflowId = await publish(admin, [
      task('a', [field('nama'), mail()], { defaultAssignees: [{ type: 'user', id: rina.id }] }),
      task('b', [field('gaji')], { permissions: { mode: 'restricted', allow: [{ type: 'user', id: budi.id }] } }),
    ])
    const run = await start(admin, workflowId, undefined, { nama: 'Siti', gaji: '9jt' })
    const path = `/runs/${run.id}/tasks/a/emails/m`
    expect(await refused(rina, 'POST', path, {})).toMatchObject({ status: 400, error: 'Pengiriman email belum diaktifkan di Pengaturan.' })
    await mailOn()
    await api(rina, 'POST', path, {})
    await api(admin, 'POST', path, {})
    const texts = (await outbox()).map((m) => m.text_body)
    // The admin's mail may already have left the outbox: only the first one is certain to keep its text.
    expect(texts.join('|')).toContain('Nama Siti, gaji [gaji]')
    expect((await refused(rina, 'POST', `/runs/${run.id}/tasks/b/emails/m`, {})).status).toBe(404)
  })

  it('never blocks a task and records an automatic mail that cannot be sent', async () => {
    const workflowId = await publish(admin, [task('a', [field('surel'), mail({ to: '{{surel}}', trigger: 'on_complete' })])])
    await mailOn()
    const run = await start(admin, workflowId)
    expect((await api<RunDetail>(admin, 'POST', `/runs/${run.id}/tasks/a/complete`)).status).toBe('completed')
    expect(await outbox()).toEqual([])
    const log = await api<{ items: { action: string; summary: string }[] }>(admin, 'GET', '/api/admin/alurkerja/activity')
    expect(log.items.find((i) => i.action === 'email.failed')?.summary).toContain('Alamat email penerima tidak valid: [surel]')
  })

  it('is not published without a recipient, subject, and text', async () => {
    const wf = await api<WorkflowDetail>(admin, 'POST', '/workflows', { title: 'X', scope: 'org', draft: { schemaVersion: 1, roleSlots: [], runDueRule: null, tasks: [task('a', [mail({ to: '' })])], rules: [] } })
    expect(await refused(admin, 'POST', `/workflows/${wf.id}/publish`, {})).toMatchObject({ status: 400 })
  })
})

// --- REST API ---

describe('REST API', () => {
  const v1 = (key: string | null, method: string, path: string, body?: unknown) =>
    exports.default.fetch(new Request(`${ORIGIN}/api/v1${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
    }))

  it('acts as the admin who made the key, within its scope, until it is revoked', async () => {
    const workflowId = await publish(admin, [task('a', [field('nama', { required: true })])])
    const make = (write: boolean) => api<{ token: string; key: { id: number; prefix: string } }>(admin, 'POST', '/api/admin/alurkerja/api-keys', { name: 'ERP', write })
    const [reader, writer] = [await make(false), await make(true)]
    expect(JSON.stringify(await api(admin, 'GET', '/api/admin/alurkerja/api-keys'))).not.toContain(writer.token)

    expect((await v1(null, 'GET', '/me')).status).toBe(401)
    expect((await v1('ak_salah', 'GET', '/me')).status).toBe(401)
    // A browser session is no key.
    expect((await call('/api/v1/me', { cookie: admin.cookie })).status).toBe(401)
    expect(await (await v1(reader.token, 'GET', '/me')).json()).toEqual({ userId: admin.id, orgRole: 'admin', scopes: ['read'] })
    expect((await v1(reader.token, 'POST', '/runs', { workflowId })).status).toBe(403)

    const started = await v1(writer.token, 'POST', '/runs', { workflowId, title: 'Lewat API' })
    expect(started.status).toBe(201)
    const run = await started.json<{ id: number }>()
    expect((await v1(writer.token, 'POST', `/runs/${run.id}/tasks/a/complete`)).status).toBe(400)
    expect((await v1(writer.token, 'PATCH', `/runs/${run.id}`, { values: { nama: 'Siti' } })).status).toBe(200)
    expect(await (await v1(writer.token, 'POST', `/runs/${run.id}/tasks/a/complete`)).json()).toMatchObject({ status: 'completed', tasks: [{ key: 'a', completedBy: admin.id, fields: [{ key: 'nama', value: 'Siti' }] }] })
    expect(await (await v1(reader.token, 'GET', '/runs?status=completed')).json()).toMatchObject({ total: 1, runs: [{ id: run.id, title: 'Lewat API' }] })
    expect((await v1(reader.token, 'GET', '/runs?status=x')).status).toBe(400)
    expect(await (await v1(reader.token, 'GET', '/workflows')).json()).toMatchObject({ workflows: [{ id: workflowId }] })
    expect(await (await v1(reader.token, 'GET', `/workflows/${workflowId}`)).json()).toMatchObject({ tasks: [{ key: 'a' }] })

    const set = await api<{ id: number }>(admin, 'POST', '/datasets', { name: 'Kota', description: '', columns: [{ key: 'kota', label: 'Kota', type: 'text', required: true }] })
    expect((await v1(writer.token, 'POST', `/datasets/${set.id}/rows`, { kota: 'Solo' })).status).toBe(201)
    expect(await (await v1(reader.token, 'GET', `/datasets/${set.id}/rows`)).json()).toMatchObject({ rows: [{ data: { kota: 'Solo' } }], truncated: false })
    expect(await (await v1(reader.token, 'GET', '/datasets')).json()).toMatchObject({ dataSets: [{ id: set.id, rowCount: 1 }] })
    expect((await v1(reader.token, 'GET', '/tidak-ada')).status).toBe(404)

    await api(admin, 'DELETE', `/api/admin/alurkerja/api-keys/${reader.key.id}`)
    expect((await v1(reader.token, 'GET', '/me')).status).toBe(401)
    await inDb((sql) => { sql.exec('UPDATE users SET active = 0 WHERE id = ?', admin.id) })
    expect((await v1(writer.token, 'GET', '/me')).status).toBe(401)
  })
})

