import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type {
  CommentItem,
  FileMeta,
  LibraryPayload,
  MyWorkPayload,
  NotificationsPayload,
  OrgMembership,
  PrincipalRef,
  ReportFieldOption,
  ReportRunRow,
  RunDetail,
  RunSummary,
  RunValues,
  WorkflowDetail,
  WorkflowSchemaV1,
} from './contract'
import { evaluateRunLogic } from './logic'
import type { LiveEvent } from './realtime'

// Tasks restricted to others: nothing of them leaves the Durable Object. Every text, key, and value of the restricted
// tasks below contains "zqx", so one look at the raw answer tells whether something got out. The one exception is the
// field `upah`: a visible task names it in a snippet, and that template belongs to the visible task.

const SECRET = /zqx/i
type Account = { id: number; cookie: string }

async function member(admin: string, username: string, orgRole: 'builder' | 'user' | 'guest' = 'user'): Promise<Account> {
  const cookie = await accountSession(admin, username, 'member')
  const { userId } = await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()
  expect((await call(`/api/admin/alurkerja/members/${userId}`, { method: 'PATCH', cookie: admin, body: { orgRole } })).status).toBe(200)
  return { id: userId, cookie }
}

/** Raw answer of a request that must succeed. */
async function raw(who: Account, method: string, path: string, body?: unknown): Promise<string> {
  const res = await call(`/api/alurkerja${path}`, { method, cookie: who.cookie, ...(body === undefined ? {} : { body }) })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`)
  return text
}
const json = async <T>(who: Account, method: string, path: string, body?: unknown) => JSON.parse(await raw(who, method, path, body)) as T
const refused = async (who: Account, method: string, path: string, body: unknown = method === 'GET' ? undefined : {}) => {
  const res = await call(`/api/alurkerja${path}`, { method, cookie: who.cookie, ...(body === undefined ? {} : { body }) })
  const text = await res.text()
  expect(text).not.toMatch(SECRET)
  return res.status
}

const user = (who: Account): PrincipalRef => ({ type: 'user', id: who.id })

function payroll({ nadia, sinta }: { nadia: Account; sinta: Account }): WorkflowSchemaV1 {
  const permissions = { mode: 'restricted' as const, allow: [user(nadia)] }
  return {
    schemaVersion: 1,
    roleSlots: [{ key: 'pic', label: 'PIC' }, { key: 'zqx_slot', label: 'ZQX petugas gaji' }],
    runDueRule: { anchor: 'date_field', anchorKey: 'zqx_tanggal', offsetValue: 1, offsetUnit: 'days' },
    tasks: [
      {
        key: 't_isi', title: 'Isi data', kind: 'task', isStop: false, roleSlotKey: 'pic',
        dueRule: { anchor: 'task_completed', anchorKey: 't_zqx', offsetValue: 1, offsetUnit: 'days' },
        widgets: [
          { kind: 'content', type: 'snippet', key: 'w_snip', template: 'Halo {{nama}}, upah {{upah}}' },
          { kind: 'content', type: 'subtasks', key: 'w_sub', items: [{ key: 'a', label: 'Satu' }] },
          { kind: 'field', type: 'short_text', key: 'nama', label: 'Nama' },
          { kind: 'field', type: 'short_text', key: 'catatan', label: 'Catatan' },
          { kind: 'field', type: 'short_text', key: 'khusus', label: 'Khusus' },
        ],
      },
      {
        key: 't_zqx', title: 'ZQX data gaji', kind: 'task', isStop: false, roleSlotKey: 'zqx_slot', permissions,
        widgets: [
          { kind: 'content', type: 'subtasks', key: 'zqx_sub', items: [{ key: 'a', label: 'ZQX sub' }] },
          { kind: 'field', type: 'short_text', key: 'zqx_gaji', label: 'ZQX gaji', defaultValue: 'zqx-awal' },
          { kind: 'field', type: 'short_text', key: 'upah', label: 'ZQX upah' },
          { kind: 'field', type: 'date', key: 'zqx_tanggal', label: 'ZQX tanggal' },
          { kind: 'field', type: 'file_upload', key: 'zqx_file', label: 'ZQX slip' },
        ],
      },
      {
        key: 't_zqx_ok', title: 'ZQX persetujuan gaji', kind: 'approval', isStop: false, permissions, widgets: [],
        approval: { mode: 'single', steps: [{ label: 'ZQX direktur', approvers: [user(nadia)] }] },
      },
      {
        key: 't_setuju', title: 'Persetujuan', kind: 'approval', isStop: false, widgets: [],
        approval: { mode: 'single', reopenTaskKey: 't_zqx', steps: [{ label: 'Manajer', approvers: [user(nadia), user(sinta)] }] },
      },
      { key: 't_lanjut', title: 'Tindak lanjut', kind: 'task', isStop: false, widgets: [] },
      { key: 't_umum', title: 'Umum', kind: 'task', isStop: false, widgets: [] },
    ],
    rules: [
      {
        id: 'r1', note: 'Bila ZQX tinggi', match: 'all', conditions: [{ fieldKey: 'zqx_gaji', op: 'is', value: 'zqx-tinggi' }],
        actions: [{ effect: 'show', targetType: 'task', targetKey: 't_lanjut' }, { effect: 'show', targetType: 'field', targetKey: 'catatan' }],
      },
      {
        id: 'r2', note: 'Sembunyikan ZQX', match: 'all', conditions: [{ fieldKey: 'nama', op: 'is', value: 'VIP' }],
        actions: [
          { effect: 'hide', targetType: 'task', targetKey: 't_umum' },
          { effect: 'show', targetType: 'field', targetKey: 'khusus' },
          { effect: 'hide', targetType: 'field', targetKey: 'zqx_file' },
        ],
      },
      { id: 'r3', match: 'all', conditions: [{ fieldKey: 'nama', op: 'is', value: 'Tanpa catatan' }], actions: [{ effect: 'hide', targetType: 'field', targetKey: 'catatan' }] },
    ],
  }
}

async function publish(owner: Account, draft: WorkflowSchemaV1, id?: number) {
  const body = { title: 'Penggajian', emoji: '', description: '', scope: 'org', folderId: null, draft }
  const workflow = id === undefined
    ? await json<WorkflowDetail>(owner, 'POST', '/workflows', body)
    : await json<WorkflowDetail>(owner, 'PUT', `/workflows/${id}`, body)
  await raw(owner, 'POST', `/workflows/${workflow.id}/publish`)
  return workflow.id
}

/** boss is an admin, nadia may see the restricted tasks, sinta may not. sinta and nadia are both plain users. */
async function office() {
  const { cookie, user: account } = await bootstrapAdmin('boss')
  const boss: Account = { id: account.id, cookie }
  const people = { boss, nadia: await member(cookie, 'nadia'), sinta: await member(cookie, 'sinta') }
  return { ...people, workflowId: await publish(boss, payroll(people)) }
}
type Office = Awaited<ReturnType<typeof office>>

const FILLED: RunValues = { zqx_gaji: 'zqx-tinggi', upah: 'zqx-25-juta', zqx_tanggal: '2030-01-15' }

/** A run started by `starter`, whose restricted tasks nadia filled in and approved. */
async function filledRun({ nadia, sinta, workflowId }: Office, starter: Account, title = 'Gaji Budi') {
  const started = await raw(starter, 'POST', '/runs', { workflowId, title, roleMap: { pic: user(sinta), zqx_slot: user(nadia) } })
  const { id } = JSON.parse(started) as RunDetail
  await raw(nadia, 'PATCH', `/runs/${id}/values`, { values: FILLED })
  await raw(nadia, 'POST', `/runs/${id}/tasks/t_zqx_ok/approve`, { decision: 'approved', note: 'ZQX sesuai' })
  return { id, started }
}

/** Every answer that carries a run, as `who`, on a run they started. */
async function everyAnswer(world: Office, who: Account) {
  const { id, started } = await filledRun(world, who)
  const task = `/runs/${id}/tasks`
  return {
    id,
    answers: {
      start: started,
      get: await raw(who, 'GET', `/runs/${id}`),
      values: await raw(who, 'PATCH', `/runs/${id}/values`, { values: { nama: 'VIP' }, subtasks: { taskKey: 't_isi', done: ['w_sub:a'] } }),
      complete: await raw(who, 'POST', `${task}/t_isi/complete`, {}),
      reopen: await raw(who, 'POST', `${task}/t_isi/reopen`, {}),
      approve: await raw(who, 'POST', `${task}/t_setuju/approve`, { decision: 'approved', note: 'Oke' }),
      reset: await raw(who, 'POST', `${task}/t_setuju/reset-approval`, {}),
      assignees: await raw(who, 'PUT', `${task}/t_isi/assignees`, { assignees: [user(world.sinta)] }),
    },
  }
}

describe('a run with tasks restricted to others', () => {
  it('sends nothing of them to a caller who may not see them, in any answer that carries a run', async () => {
    const world = await office()
    const { answers } = await everyAnswer(world, world.sinta)
    for (const [name, text] of Object.entries(answers)) expect(text, name).not.toMatch(SECRET)

    const run = JSON.parse(answers.assignees) as RunDetail
    expect(run.schema.tasks.map((t) => t.key)).toEqual(['t_isi', 't_setuju', 't_lanjut', 't_umum'])
    expect(run.taskRuns.map((t) => t.taskKey)).toEqual(['t_isi', 't_setuju', 't_lanjut', 't_umum'])
    expect(run.totalTasks).toBe(3)
    expect(run.values).toEqual({ nama: 'VIP' })
    expect(run.roleMap).toEqual({ pic: user(world.sinta) })
    expect(run.schema.roleSlots.map((s) => s.key)).toEqual(['pic'])
    expect(run.approvals).toMatchObject([{ taskKey: 't_setuju', note: 'Oke' }])
    expect(run.hiddenFields).toEqual([])
    // Rules on `zqx_gaji` are gone, with every other rule about their targets (r3); r2 keeps its visible targets.
    expect(run.schema.rules).toEqual([{
      id: 'r2', match: 'all', conditions: [{ fieldKey: 'nama', op: 'is', value: 'VIP' }],
      actions: [{ effect: 'hide', targetType: 'task', targetKey: 't_umum' }, { effect: 'show', targetType: 'field', targetKey: 'khusus' }],
    }])
  })

  it('sends all of it to a permitted user and to an admin', async () => {
    const world = await office()
    const full = payroll(world)
    for (const who of [world.nadia, world.boss]) {
      const { answers } = await everyAnswer(world, who)
      for (const [name, text] of Object.entries(answers)) {
        const run = JSON.parse(text) as RunDetail
        expect(run.schema.tasks.map((t) => t.key), name).toEqual(full.tasks.map((t) => t.key))
        expect(run.schema.rules, name).toEqual(full.rules)
        expect(run.roleMap, name).toMatchObject({ zqx_slot: user(world.nadia) })
        expect(run.values, name).toMatchObject(name === 'start' ? { zqx_gaji: 'zqx-awal' } : FILLED)
        if (name !== 'start') expect(run.approvals.map((a) => a.note), name).toContain('ZQX sesuai')
        if (name === 'values') expect(run.hiddenFields).toEqual(['zqx_file'])
      }
    }
  })

  it('keeps showing what the hidden rules decided, and evaluates the other rules on what is typed', async () => {
    const world = await office()
    const { id } = await filledRun(world, world.sinta)
    const get = (who: Account) => json<RunDetail>(who, 'GET', `/runs/${id}`)

    const shown = await get(world.sinta)
    expect(evaluateRunLogic(shown, shown.values)).toEqual({ hiddenTasks: new Set(), hiddenFields: new Set(['khusus']) })
    expect(evaluateRunLogic(shown, { nama: 'VIP' })).toEqual({ hiddenTasks: new Set(['t_umum']), hiddenFields: new Set() })

    await raw(world.nadia, 'PATCH', `/runs/${id}/values`, { values: { zqx_gaji: 'zqx-rendah' } })
    const hidden = await get(world.sinta)
    expect(evaluateRunLogic(hidden, { nama: 'VIP' })).toEqual({ hiddenTasks: new Set(['t_lanjut', 't_umum']), hiddenFields: new Set(['catatan']) })
    const permitted = await get(world.nadia)
    expect(evaluateRunLogic(permitted, permitted.values).hiddenTasks).toEqual(new Set(['t_lanjut']))
  })

  it('does not let a caller who may not see them change them, and a save leaves their values alone', async () => {
    const world = await office()
    const { nadia, sinta, workflowId } = world
    const { id } = await filledRun(world, sinta)
    const before = await json<RunDetail>(nadia, 'GET', `/runs/${id}`)

    // The page sends back what it got, with a change.
    const seen = await json<RunDetail>(sinta, 'GET', `/runs/${id}`)
    await raw(sinta, 'PATCH', `/runs/${id}/values`, { values: { ...seen.values, nama: 'VIP' } })

    const task = `/runs/${id}/tasks`
    for (const key of ['zqx_gaji', 'upah']) expect(await refused(sinta, 'PATCH', `/runs/${id}/values`, { values: { [key]: null } })).toBe(403)
    expect(await refused(sinta, 'PATCH', `/runs/${id}/values`, { subtasks: { taskKey: 't_zqx', done: [] } })).toBe(404)
    expect(await refused(sinta, 'POST', `${task}/t_zqx/complete`)).toBe(404)
    expect(await refused(sinta, 'POST', `${task}/t_zqx/reopen`)).toBe(404)
    expect(await refused(sinta, 'PUT', `${task}/t_zqx/assignees`, { assignees: [user(sinta)] })).toBe(404)
    expect(await refused(sinta, 'POST', `${task}/t_zqx_ok/approve`, { decision: 'approved', note: '' })).toBe(404)
    expect(await refused(sinta, 'POST', `${task}/t_zqx_ok/reset-approval`)).toBe(404)
    // Not at the start either: it would replace a default they cannot see, and an invalid date would name the field.
    expect(await refused(sinta, 'POST', '/runs', { workflowId, title: 'x', roleMap: {}, initialValues: { zqx_tanggal: 'bukan tanggal' } })).toBe(403)

    const after = await json<RunDetail>(nadia, 'GET', `/runs/${id}`)
    expect(after.values).toEqual({ ...before.values, nama: 'VIP' })
    const state = (run: RunDetail) => run.taskRuns.filter((t) => t.taskKey.startsWith('t_zqx'))
    expect(state(after)).toEqual(state(before))
  })
})

describe('a workflow template with tasks restricted to others', () => {
  it('leaves them out for a member who may not see them nor edit the workflow, and keeps the role slots to start a run', async () => {
    const world = await office()
    const { boss, nadia, sinta, workflowId } = world
    const full = payroll(world)
    const builder = await member(boss.cookie, 'bima', 'builder')
    const summary = async (who: Account) => (await json<LibraryPayload>(who, 'GET', '/library')).workflows[0]!

    const text = await raw(sinta, 'GET', `/workflows/${workflowId}`)
    const { draft, publishedSchema, taskCount } = JSON.parse(text) as WorkflowDetail
    for (const schema of [draft, publishedSchema!]) {
      expect(schema.roleSlots.map((s) => s.key)).toEqual(['pic', 'zqx_slot'])
      expect(JSON.stringify({ ...schema, roleSlots: [] })).not.toMatch(SECRET)
      expect(schema.tasks.map((t) => t.key)).toEqual(['t_isi', 't_setuju', 't_lanjut', 't_umum'])
    }
    expect([taskCount, (await summary(sinta)).taskCount]).toEqual([4, 4])

    // On the list; an editor who is not; an admin.
    for (const who of [nadia, builder, boss]) {
      const detail = await json<WorkflowDetail>(who, 'GET', `/workflows/${workflowId}`)
      for (const schema of [detail.draft, detail.publishedSchema!]) {
        expect(schema.tasks.map((t) => t.key)).toEqual(full.tasks.map((t) => t.key))
        expect(schema.rules).toEqual(full.rules)
      }
      expect((await summary(who)).taskCount).toBe(6)
    }

    // The editor saves what they got: the restricted tasks are still there.
    const { title, emoji, description, scope, folderId, draft: edited } = await json<WorkflowDetail>(builder, 'GET', `/workflows/${workflowId}`)
    await raw(builder, 'PUT', `/workflows/${workflowId}`, { title, emoji, description, scope, folderId, draft: edited })
    expect((await json<WorkflowDetail>(nadia, 'GET', `/workflows/${workflowId}`)).draft.tasks).toHaveLength(6)
    expect(await refused(sinta, 'PUT', `/workflows/${workflowId}`, { title, emoji, description, scope, folderId, draft })).toBe(403)
  })
})

describe('reports, lists, and My Work', () => {
  const FIELDS = 'fields=nama,zqx_gaji,upah'

  it('fills restricted fields only for callers who may see them, by the version of each run, in the list and the CSV', async () => {
    const world = await office()
    const { boss, nadia, sinta, workflowId } = world
    const { id: first } = await filledRun(world, sinta, 'Versi satu')
    // Version 2 opens the task to everyone: its runs show the value, those of version 1 still do not.
    const open = payroll(world)
    open.tasks[1]!.permissions = { mode: 'all' }
    await publish(boss, open, workflowId)
    const { id: second } = await filledRun(world, sinta, 'Versi dua')

    const query = `workflowId=${workflowId}&${FIELDS}`
    for (const [who, inFirst, total] of [[sinta, '', 4], [nadia, 'zqx-tinggi', 6], [boss, 'zqx-tinggi', 6]] as const) {
      const page = await json<ListPage<ReportRunRow>>(who, 'GET', `/reports?${query}`)
      const row = (id: number) => page.items.find((item) => item.id === id)!
      expect(row(first).fields).toEqual({ nama: '', zqx_gaji: inFirst, upah: inFirst && 'zqx-25-juta' })
      expect(row(first).totalTasks).toBe(total)
      expect(row(second).fields).toEqual({ nama: '', zqx_gaji: 'zqx-tinggi', upah: 'zqx-25-juta' })
      expect(row(second).totalTasks).toBe(total === 4 ? 5 : 6)

      const lines = (await raw(who, 'GET', `/reports/export?${query}`)).split('\r\n')
      const line = (title: string) => lines.find((l) => l.includes(title))!
      expect(line('Versi satu').includes('zqx-tinggi')).toBe(inFirst !== '')
      expect(line('Versi satu').includes('zqx-25-juta')).toBe(inFirst !== '')
      expect(line('Versi dua')).toContain('zqx-25-juta')

      const runs = await json<RunSummary[]>(who, 'GET', `/runs?workflowId=${workflowId}`)
      expect(runs.find((run) => run.id === first)!.totalTasks).toBe(total)
    }
  })

  it('offers restricted fields as columns only to callers who may see them', async () => {
    const { boss, nadia, sinta, workflowId } = await office()
    const keys = async (who: Account) => (await json<ReportFieldOption[]>(who, 'GET', `/reports/fields?workflowId=${workflowId}`)).map((f) => f.key)
    expect(await keys(sinta)).toEqual(['nama', 'catatan', 'khusus'])
    for (const who of [nadia, boss]) expect(await keys(who)).toEqual(['nama', 'catatan', 'khusus', 'zqx_gaji', 'upah', 'zqx_tanggal', 'zqx_file'])

    // A draft that was never published answers like a missing workflow, as in the library.
    const draft = await json<WorkflowDetail>(boss, 'POST', '/workflows', { title: 'Draf', emoji: '', description: '', scope: 'org', folderId: null, draft: payroll({ nadia, sinta }) })
    expect(await refused(sinta, 'GET', `/reports/fields?workflowId=${draft.id}`)).toBe(404)
    expect(await raw(boss, 'GET', `/reports/fields?workflowId=${draft.id}`)).toMatch(SECRET)
  })

  it('exports and lists more runs than a query takes parameters', async () => {
    const world = await office()
    const db = database(env)
    for (let i = 0; i < 101; i += 1) await db.alurkerjaStartRun(world.sinta.id, { workflowId: world.workflowId, title: `Eksekusi ${i}`, roleMap: {} })
    for (const who of [world.sinta, world.boss]) {
      const csv = await raw(who, 'GET', `/reports/export?${FIELDS.replace('zqx_gaji,', '')}`)
      expect(csv.match(/Eksekusi \d+/g)).toHaveLength(101)
      expect(await json<RunSummary[]>(who, 'GET', '/runs')).toHaveLength(101)
    }
  })

  it('leaves a task out of My Work when its assignee may not see it', async () => {
    const world = await office()
    const { boss, nadia, sinta, workflowId } = world
    // boss gives the restricted task to sinta, who is not on its list; nadia is.
    const run = await json<RunDetail>(boss, 'POST', '/runs', { workflowId, title: 'Gaji', roleMap: { pic: user(sinta), zqx_slot: user(sinta) } })
    expect(await raw(sinta, 'GET', '/my-work')).not.toMatch(SECRET)
    expect((await json<MyWorkPayload>(sinta, 'GET', '/my-work')).taskRuns.map((t) => t.taskKey)).toEqual(expect.arrayContaining(['t_isi', 't_setuju']))
    await raw(boss, 'PUT', `/runs/${run.id}/tasks/t_zqx/assignees`, { assignees: [user(nadia), user(boss)] })
    for (const who of [nadia, boss]) expect(await raw(who, 'GET', '/my-work')).toMatch(/ZQX data gaji/)
  })
})

describe('comments, notifications, live events, search, and files', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
  async function listen(who: Account) {
    const res = await call('/api/alurkerja/live', { cookie: who.cookie, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
    const ws = res.webSocket!
    ws.accept()
    const events: LiveEvent[] = []
    ws.addEventListener('message', (event) => events.push(JSON.parse(String(event.data)) as LiveEvent))
    return { ws, events }
  }

  it('tells only those who may see a restricted task about its comments, decisions, and assignment', async () => {
    const world = await office()
    const { boss, nadia, sinta } = world
    const { id } = await filledRun(world, sinta)
    const run = await json<RunDetail>(nadia, 'GET', `/runs/${id}`)
    const idOf = (key: string) => run.taskRuns.find((t) => t.taskKey === key)!.id
    const secret = { entityType: 'task_run', entityId: idOf('t_zqx') }

    const sockets = [await listen(sinta), await listen(nadia), await listen(boss)] as const
    const comment = await json<CommentItem>(boss, 'POST', '/comments', { ...secret, body: 'ZQX perlu dicek' })
    await raw(boss, 'POST', '/comments', { entityType: 'task_run', entityId: idOf('t_isi'), body: 'Terlihat' })
    // sinta becomes an assignee of the restricted task, still without permission to see it.
    await raw(boss, 'PUT', `/runs/${id}/tasks/t_zqx/assignees`, { assignees: [user(sinta), user(nadia)] })
    await settle()

    const commentsSeen = sockets.map(({ events }) => events.flatMap((e) => (e.t === 'comments' ? [e.entityId] : [])))
    expect(commentsSeen).toEqual([[idOf('t_isi')], [idOf('t_zqx'), idOf('t_isi')], [idOf('t_zqx'), idOf('t_isi')]])
    for (const { ws } of sockets) ws.close()

    // sinta started the run: told about the visible task, not about the decision, comment, or assignment on the others.
    const titles = async (who: Account) => (await json<NotificationsPayload>(who, 'GET', '/notifications')).items.map((n) => n.title)
    expect(await raw(sinta, 'GET', '/notifications')).not.toMatch(SECRET)
    expect(await titles(sinta)).toEqual([expect.stringContaining('mengomentari "Isi data')])
    expect(await titles(nadia)).toEqual(expect.arrayContaining([expect.stringContaining('ZQX data gaji'), expect.stringContaining('Anda ditugaskan pada tugas')]))
    // An admin who started the run is told, although not on the list.
    const { id: ofBoss } = await filledRun(world, boss, 'Gaji Ani')
    expect(await titles(boss)).toEqual([expect.stringMatching(/menyetujui "ZQX persetujuan gaji" pada "Gaji Ani"/)])

    const path = `/comments?entityType=task_run&entityId=${secret.entityId}`
    expect(await refused(sinta, 'GET', path)).toBe(404)
    expect(await refused(sinta, 'POST', '/comments', { ...secret, body: 'x' })).toBe(404)
    expect(await refused(sinta, 'DELETE', `/comments/${comment.id}`)).toBe(404)
    for (const who of [nadia, boss]) expect(await raw(who, 'GET', path)).toContain('ZQX perlu dicek')

    // Search finds runs by their own title and workflow, never by a task or a value; the activity log is for admins.
    for (const who of [sinta, nadia, boss]) expect(await json(who, 'GET', '/search?q=zqx')).toEqual({ items: [] })
    expect(await json(sinta, 'GET', '/search?q=gaji')).toMatchObject({ items: [{ kind: 'workflow' }, { id: `run:${ofBoss}` }, { id: `run:${id}` }] })
    expect((await call('/api/admin/alurkerja/activity', { cookie: sinta.cookie })).status).toBe(403)
    expect(await (await call('/api/admin/alurkerja/activity', { cookie: boss.cookie })).text()).toMatch(SECRET)
  })

  it('answers a file of a restricted task like a missing one', async () => {
    const world = await office()
    const { boss, nadia, sinta } = world
    const { id } = await filledRun(world, sinta)
    const upload = async (who: Account, target: Record<string, string>) => {
      const form = new FormData()
      for (const [key, value] of Object.entries(target)) form.set(key, value)
      form.set('file', new File([new TextEncoder().encode('%PDF-1.4\n')], 'zqx-slip.pdf', { type: 'application/pdf' }))
      return exports.default.fetch(new Request(`${ORIGIN}/api/alurkerja/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: who.cookie }, body: form }))
    }
    const field = { targetType: 'run_field', runId: String(id), taskKey: 't_zqx', widgetKey: 'zqx_file' }
    expect((await upload(sinta, field)).status).toBe(404)
    const sent = await upload(nadia, field)
    expect(sent.status).toBe(201)
    const file = await sent.json<FileMeta>()

    expect(await raw(sinta, 'GET', `/runs/${id}`)).not.toMatch(SECRET)
    expect(await refused(sinta, 'GET', `/files/${file.id}`)).toBe(404)
    expect(await refused(sinta, 'DELETE', `/files/${file.id}`)).toBe(404)
    for (const who of [nadia, boss]) expect((await call(`/api/alurkerja/files/${file.id}`, { cookie: who.cookie })).status).toBe(200)

    // A guest reads the file widgets of the tasks they see in their run, not those of the restricted task beside them.
    const guest = await member(boss.cookie, 'tamu', 'guest')
    const template = { targetType: 'workflow_widget', workflowId: String(world.workflowId), widgetKey: 'w_file' }
    const [visible, restricted] = [await (await upload(boss, template)).json<FileMeta>(), await (await upload(boss, template)).json<FileMeta>()]
    const schema = payroll(world)
    schema.tasks[0]!.widgets.push({ kind: 'content', type: 'file', key: 'w_file', fileId: visible.id })
    schema.tasks[1]!.widgets.push({ kind: 'content', type: 'file', key: 'zqx_w_file', fileId: restricted.id })
    await publish(boss, schema, world.workflowId)
    await raw(boss, 'POST', '/runs', { workflowId: world.workflowId, title: 'Tamu', roleMap: { pic: user(guest) } })
    // A plain user reads the template by the same rule; who is on the list, or may edit the workflow, reads both.
    const builder = await member(boss.cookie, 'bima', 'builder')
    const status = async (who: Account, fileId: number) => (await call(`/api/alurkerja/files/${fileId}`, { cookie: who.cookie })).status
    for (const who of [guest, sinta]) expect([await status(who, visible.id), await status(who, restricted.id)]).toEqual([200, 404])
    for (const who of [nadia, builder, boss]) expect([await status(who, visible.id), await status(who, restricted.id)]).toEqual([200, 200])
  })
})
