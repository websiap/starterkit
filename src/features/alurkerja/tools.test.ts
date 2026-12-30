import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { McpScope } from '@/features/mcp/contract'
import { inMain, issue, saveMcp, BASE_URL } from '@/features/mcp/testing'
import { database } from '@/server/db'
import { callTool, consentLines, tools, type ToolCaller } from '@/server/tools'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { DataSetDetail, OrgMembership, PageDetail, RunDetail, WorkflowDetail, WorkflowSchemaV1 } from './contract'
import { richFromText } from './richtext'
import { consent } from './tools'

// TC-13: the alurkerja tools through the real registry, Worker helper, and Durable Object, as an MCP call runs them.

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']
const READ_TOOLS = ['dataSetList', 'dataSetQuery', 'myWork', 'pageGet', 'pageSearch', 'runGet', 'runList', 'workflowGet', 'workflowList'].map(name => `alurkerja.${name}`)
const WRITE_TOOLS = ['approvalDecide', 'commentAdd', 'runStart', 'taskComplete', 'taskCreate', 'taskUpdateFields'].map(name => `alurkerja.${name}`)
const GUEST_ERROR = 'Peran Tamu tidak bisa menghubungkan aplikasi AI (MCP).'

type Account = { id: number; cookie: string; caller: ToolCaller }
type ToolTask = {
  id: number; key: string; status: string; content: { type: string; text: string; pageId?: number }[]; subtasks: { id: string; done: boolean }[]
  fields: { key: string; value: unknown; options?: string[] }[]; approval: null | { steps: { status: string; active: boolean }[]; decisions: { actorName: string; decision: string; note: string }[] }
}
type ToolRun = { id: number; title: string; status: string; startedBy: number; totalTasks: number; completedTasks: number; tasks: ToolTask[] }

async function callerOf(cookie: string, scopes: McpScope[] = BOTH): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: Account | ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), 'caller' in who ? who.caller : who, `alurkerja.${name}`, args)
async function data<T>(who: Account, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}

async function member(adminCookie: string, username: string, orgRole: 'builder' | 'user' | 'guest'): Promise<Account> {
  const cookie = await accountSession(adminCookie, username, 'member')
  const { userId } = await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()
  await setRole(adminCookie, userId, orgRole)
  return { id: userId, cookie, caller: await callerOf(cookie) }
}
async function setRole(adminCookie: string, userId: number, orgRole: string) {
  expect((await call(`/api/admin/alurkerja/members/${userId}`, { method: 'PATCH', cookie: adminCookie, body: { orgRole } })).status).toBe(200)
}
async function post<T>(cookie: string, path: string, body?: unknown) {
  const res = await call(`/api/alurkerja${path}`, { method: 'POST', cookie, ...(body === undefined ? {} : { body }) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res.json<T>()
}
async function publishedWorkflow(cookie: string, title: string, draft: WorkflowSchemaV1, scope: 'org' | 'private' = 'org') {
  const workflow = await post<WorkflowDetail>(cookie, '/workflows', { title, emoji: '', description: `Tentang ${title}`, scope, folderId: null, draft })
  await post(cookie, `/workflows/${workflow.id}/publish`)
  return workflow
}
const countRows = (table: string) => inMain(state => state.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)

/** An admin, a builder, an approver, a user with no part in anything, and a guest. */
async function world() {
  const { cookie: admin, user } = await bootstrapAdmin('boss')
  return {
    admin,
    boss: { id: user.id, cookie: admin, caller: await callerOf(admin) } satisfies Account,
    nadia: await member(admin, 'nadia', 'builder'),
    maya: await member(admin, 'maya', 'user'),
    orang: await member(admin, 'orang_lain', 'user'),
    tamu: await member(admin, 'tamu', 'guest'),
  }
}

/** Fill in (Stop Task) → approval by maya → a guest's task, plus a task restricted to nadia. */
const onboarding = (ids: { nadia: number; maya: number; tamu: number; pageId: number; dataSetId: number }): WorkflowSchemaV1 => ({
  schemaVersion: 1,
  roleSlots: [{ key: 'pic', label: 'PIC' }],
  tasks: [
    {
      key: 't_isi', title: 'Isi data', kind: 'task', isStop: true, roleSlotKey: 'pic',
      widgets: [
        { kind: 'content', type: 'text', key: 'w_text', doc: richFromText('Isi sesuai KTP.') },
        { kind: 'content', type: 'page', key: 'w_page', pageId: ids.pageId },
        { kind: 'content', type: 'snippet', key: 'w_snip', template: 'Halo {{nama}}, gaji {{gaji}}' },
        { kind: 'content', type: 'subtasks', key: 'w_sub', items: [{ key: 'os', label: 'Pasang OS' }, { key: 'mail', label: 'Buat email' }] },
        { kind: 'field', type: 'short_text', key: 'nama', label: 'Nama', required: true },
        { kind: 'field', type: 'dropdown', key: 'kota', label: 'Kota', dataSetLookup: { dataSetId: ids.dataSetId, columnKey: 'kota' } },
        { kind: 'field', type: 'short_text', key: 'catatan_vip', label: 'Catatan VIP' },
      ],
    },
    { key: 't_setuju', title: 'Persetujuan', kind: 'approval', isStop: true, approval: { mode: 'single', steps: [{ label: 'Manajer', approvers: [{ type: 'user', id: ids.maya }] }] }, widgets: [] },
    { key: 't_tamu', title: 'Tugas tamu', kind: 'task', isStop: false, defaultAssignees: [{ type: 'user', id: ids.tamu }], widgets: [] },
    {
      key: 't_rahasia', title: 'Data gaji', kind: 'task', isStop: false, defaultAssignees: [{ type: 'user', id: ids.nadia }],
      permissions: { mode: 'restricted', allow: [{ type: 'user', id: ids.nadia }] },
      widgets: [{ kind: 'field', type: 'short_text', key: 'gaji', label: 'Gaji' }],
    },
  ],
  rules: [{ id: 'r1', match: 'all', conditions: [{ fieldKey: 'nama', op: 'is', value: 'VIP' }], actions: [{ effect: 'show', targetType: 'field', targetKey: 'catatan_vip' }] }],
} as WorkflowSchemaV1)

/** `world()` with an SOP page, a Data Set, and the onboarding workflow of nadia, all in the organization library. */
async function office() {
  const people = await world()
  const { nadia, maya, tamu } = people
  const page = await post<PageDetail>(nadia.cookie, '/pages', { title: 'SOP Karyawan Baru', scope: 'org', folderId: null, content: richFromText('Langkah satu\n\nLangkah dua'), reviewCycleDays: null, note: '' })
  await post(nadia.cookie, `/pages/${page.id}/publish`)
  const dataSet = await post<DataSetDetail>(nadia.cookie, '/datasets', { name: 'Cabang', description: '', columns: [{ key: 'kota', label: 'Kota', type: 'text', required: true }] })
  for (const kota of ['Bandung', 'Jakarta', 'Medan']) await post(nadia.cookie, `/datasets/${dataSet.id}/rows`, { data: { kota } })
  const workflow = await publishedWorkflow(nadia.cookie, 'Onboarding', onboarding({ nadia: nadia.id, maya: maya.id, tamu: tamu.id, pageId: page.id, dataSetId: dataSet.id }))
  return { ...people, page, dataSet, workflow }
}

describe('alurkerja tools: registry and consent', () => {
  it('registers exactly the read and write tools of the SPEC, each under its scope', () => {
    const own = [...tools.values()].filter(tool => tool.id.startsWith('alurkerja.'))
    expect(own.filter(tool => tool.scope === 'mcp:read').map(tool => tool.id)).toEqual(READ_TOOLS)
    expect(own.filter(tool => tool.scope === 'mcp:write').map(tool => tool.id)).toEqual(WRITE_TOOLS)
  })

  it('describes itself in Indonesian on the consent page, one sentence per scope', () => {
    expect(consentLines(tools, BOTH, 'member')).toEqual(expect.arrayContaining([
      { scope: 'mcp:read', text: consent.read },
      { scope: 'mcp:write', text: consent.write },
    ]))
    expect(consent.read).toMatch(/^Membaca /)
    expect(consent.write).toMatch(/^Memulai eksekusi/)
  })
})

describe('alurkerja tools: work of a permitted account (TC-13)', () => {
  it('reads the library, SOP pages, and Data Sets', async () => {
    const { nadia, maya, page, dataSet, workflow } = await office()

    expect(await data(maya, 'workflowList', { q: 'onboard' })).toMatchObject({ workflows: [{ id: workflow.id, title: 'Onboarding', publishedVersionNo: 1 }] })
    expect(await data(maya, 'workflowList', { q: 'tidak ada' })).toMatchObject({ workflows: [] })
    const template = await data<{ source: string; tasks: { key: string; fields: { key: string }[]; content: { text: string }[] }[]; roleSlots: unknown[] }>(maya, 'workflowGet', { id: workflow.id })
    expect(template).toMatchObject({ source: 'published', roleSlots: [{ key: 'pic', defaultAssignee: null }] })
    expect(template.tasks.map(task => task.key)).toEqual(['t_isi', 't_setuju', 't_tamu'])
    const full = await data<{ tasks: { key: string }[] }>(nadia, 'workflowGet', { id: workflow.id })
    expect(full.tasks.map(task => task.key)).toEqual(['t_isi', 't_setuju', 't_tamu', 't_rahasia'])
    expect(template.tasks[0]!.content[0]!.text).toBe('Isi sesuai KTP.')
    expect(template.tasks[0]!.fields.map(field => field.key)).toEqual(['nama', 'kota', 'catatan_vip'])

    expect(await data(maya, 'pageSearch', { q: 'karyawan' })).toMatchObject({ pages: [{ id: page.id, title: 'SOP Karyawan Baru', status: 'published' }] })
    expect(await data(maya, 'pageGet', { id: page.id })).toMatchObject({ id: page.id, text: 'Langkah satu\nLangkah dua' })

    expect(await data(maya, 'dataSetList')).toMatchObject({ dataSets: [{ id: dataSet.id, name: 'Cabang', rowCount: 3 }] })
    expect(await data(maya, 'dataSetQuery', { id: dataSet.id, q: 'band' })).toMatchObject({ rows: [{ data: { kota: 'Bandung' } }], truncated: false })
    const first = await data<{ rows: unknown[]; truncated: boolean }>(maya, 'dataSetQuery', { id: dataSet.id, limit: 2 })
    expect([first.rows.length, first.truncated]).toEqual([2, true])
  })

  it('starts a run, fills and completes tasks, and records the approval of the real approver, under the browser’s rules', async () => {
    const { nadia, maya, orang, boss, workflow, page } = await office()
    const started = await data<ToolRun>(nadia, 'runStart', { workflowId: workflow.id, title: 'Onboarding Budi', roleMap: { pic: { type: 'user', id: nadia.id } } })
    const task = (view: ToolRun, key: string) => view.tasks.find(item => item.key === key)!
    expect(started).toMatchObject({ title: 'Onboarding Budi', status: 'active', startedBy: nadia.id, totalTasks: 4 })
    expect(task(started, 't_isi').content).toContainEqual({ type: 'page', text: 'SOP Karyawan Baru', pageId: page.id })
    expect(task(started, 't_isi').fields.map(field => field.key)).toEqual(['nama', 'kota'])
    expect(task(started, 't_isi').fields[1]!.options).toEqual(['Bandung', 'Jakarta', 'Medan'])
    const at = { runId: started.id }

    // Rules of the runner: required field, Stop Task, unknown field, value outside the Data Set, approval by its own tool.
    expect(await run(nadia, 'taskComplete', { ...at, taskKey: 't_isi' })).toEqual({ ok: false, code: 'invalid_request', message: 'Lengkapi semua isian wajib sebelum menyelesaikan tugas.' })
    expect(await run(nadia, 'taskComplete', { ...at, taskKey: 't_rahasia' })).toMatchObject({ ok: false, message: 'Selesaikan tugas penghenti di atas terlebih dahulu.' })
    expect(await run(nadia, 'taskUpdateFields', { ...at, values: { tidak_ada: 'x' } })).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(await run(nadia, 'taskUpdateFields', { ...at, values: { kota: 'Paris' } })).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(await run(maya, 'approvalDecide', { ...at, taskKey: 't_setuju', decision: 'approved' })).toMatchObject({ ok: false, message: 'Selesaikan tugas penghenti di atas terlebih dahulu.' })

    const filled = await data<ToolRun>(nadia, 'taskUpdateFields', { ...at, values: { nama: 'VIP', kota: 'Medan' }, subtasks: { taskKey: 't_isi', done: ['w_sub:os'] } })
    expect(task(filled, 't_isi').fields).toMatchObject([{ key: 'nama', value: 'VIP' }, { key: 'kota', value: 'Medan' }, { key: 'catatan_vip', value: null }])
    expect(task(filled, 't_isi').subtasks).toEqual([{ id: 'w_sub:os', label: 'Pasang OS', done: true }, { id: 'w_sub:mail', label: 'Buat email', done: false }])
    expect(task(await data<ToolRun>(nadia, 'taskComplete', { ...at, taskKey: 't_isi' }), 't_isi').status).toBe('completed')

    expect(await run(nadia, 'taskComplete', { ...at, taskKey: 't_setuju' })).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(await data(maya, 'myWork')).toMatchObject({ tasks: [{ runId: started.id, taskKey: 't_setuju', kind: 'approval' }] })

    // Only maya approves: not the starter of the run (403), and to an outsider the run does not exist (404).
    expect(await run(nadia, 'approvalDecide', { ...at, taskKey: 't_setuju', decision: 'approved' })).toEqual({ ok: false, code: 'forbidden', message: 'Anda tidak memiliki akses untuk menyetujui tugas ini.' })
    expect(await run(orang, 'approvalDecide', { ...at, taskKey: 't_setuju', decision: 'approved' })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await run(maya, 'approvalDecide', { ...at, taskKey: 't_setuju', decision: 'rejected' })).toMatchObject({ ok: false, message: 'Cantumkan alasan penolakan.' })
    expect(await countRows('ak_approvals')).toBe(0)
    const approved = await data<ToolRun>(maya, 'approvalDecide', { ...at, taskKey: 't_setuju', decision: 'approved', note: 'Lengkap' })
    expect(task(approved, 't_setuju')).toMatchObject({ status: 'approved', approval: { steps: [{ status: 'approved', active: false }], decisions: [{ decision: 'approved', note: 'Lengkap' }] } })
    expect(await inMain(state => state.storage.sql.exec('SELECT actor_id, decision FROM ak_approvals').toArray())).toEqual([{ actor_id: maya.id, decision: 'approved' }])

    // The browser sees the same run; an admin sees every run, an outsider none.
    const browser = await (await call(`/api/alurkerja/runs/${started.id}`, { cookie: nadia.cookie })).json<RunDetail>()
    expect(browser.taskRuns.find(item => item.taskKey === 't_setuju')).toMatchObject({ status: 'approved', completedBy: maya.id })
    expect(await data(boss, 'runList', { q: 'budi', status: 'active', workflowId: workflow.id })).toMatchObject({ total: 1, items: [{ id: started.id, completedTasks: 2 }] })
    expect(await data(boss, 'runList', { assignedToMe: true })).toEqual({ items: [], total: 0 })
    expect(await data(orang, 'runList')).toEqual({ items: [], total: 0 })
  })

  it('comments under the caller’s name and creates a personal task', async () => {
    const { nadia, maya, workflow, page } = await office()
    const started = await data<ToolRun>(nadia, 'runStart', { workflowId: workflow.id })
    const approval = started.tasks.find(task => task.key === 't_setuju')!
    for (const [entityType, entityId] of [['run', started.id], ['task_run', approval.id], ['page', page.id]] as const) {
      expect(await data(maya, 'commentAdd', { entityType, entityId, body: ' Sudah dicek ' })).toMatchObject({ entityType, entityId, body: 'Sudah dicek' })
    }
    expect(await inMain(state => state.storage.sql.exec('SELECT DISTINCT author_id FROM ak_comments').toArray())).toEqual([{ author_id: maya.id }])

    const personal = await data<{ id: number }>(maya, 'taskCreate', { title: 'Telepon vendor', dueDate: '2030-01-15' })
    expect(personal).toMatchObject({ title: 'Telepon vendor', status: 'pending', dueAt: expect.stringMatching(/^2030-01-1[45]T.*Z$/) })
    expect(await data(maya, 'myWork')).toMatchObject({ personalTasks: [{ id: personal.id, bucket: 'upcoming' }] })
    expect(await data(nadia, 'myWork')).toMatchObject({ personalTasks: [] })
  })
})

describe('alurkerja tools: records of someone else (TC-13)', () => {
  it('answers a private workflow, page, and run of another user like missing ones, to read and to write', async () => {
    const { nadia, maya, orang } = await world()
    const secretFolder = await post<{ id: number }>(maya.cookie, '/folders', { name: 'Folder rahasia', scope: 'private', parentId: null })
    const schema: WorkflowSchemaV1 = {
      schemaVersion: 1, roleSlots: [], rules: [],
      tasks: [
        { key: 't1', title: 'Satu', kind: 'task', isStop: false, widgets: [{ kind: 'field', type: 'short_text', key: 'isi', label: 'Isi' }] },
        { key: 't2', title: 'Dua', kind: 'approval', isStop: false, approval: { mode: 'single', steps: [{ label: 'Saya', approvers: [{ type: 'user', id: maya.id }] }] }, widgets: [] },
      ],
    }
    const workflow = await publishedWorkflow(maya.cookie, 'Alur rahasia', schema, 'private')
    const page = await post<PageDetail>(maya.cookie, '/pages', { title: 'Halaman rahasia', scope: 'private', folderId: null, content: richFromText('Rahasia'), reviewCycleDays: null, note: '' })
    const secret = await data<ToolRun>(maya, 'runStart', { workflowId: workflow.id, title: 'Eksekusi rahasia', initialValues: { isi: 'awal' } })
    await data(maya, 'taskCreate', { title: 'Tugas rahasia' })
    expect(await data(maya, 'workflowList')).toMatchObject({ folders: [{ id: secretFolder.id }], workflows: [{ id: workflow.id }] })

    const before = [await countRows('ak_workflow_runs'), await countRows('ak_comments'), await countRows('ak_approvals')]
    // A builder manages the organization library, but not a colleague's private one.
    for (const who of [orang, nadia]) {
      expect(await data(who, 'workflowList')).toEqual({ folders: [], workflows: [] })
      expect(await data(who, 'pageSearch')).toEqual({ pages: [] })
      expect(await data(who, 'runList')).toEqual({ items: [], total: 0 })
      expect(await data(who, 'myWork')).toMatchObject({ tasks: [], personalTasks: [] })

      const same = async (name: string, args: Record<string, unknown>, missing: Record<string, unknown>) => {
        const refused = await run(who, name, args)
        expect(refused, name).toMatchObject({ ok: false, code: 'not_found' })
        expect(refused, name).toEqual(await run(who, name, { ...args, ...missing }))
      }
      const NONE = 999_999
      await same('workflowGet', { id: workflow.id }, { id: NONE })
      await same('pageGet', { id: page.id }, { id: NONE })
      await same('runGet', { id: secret.id }, { id: NONE })
      await same('runStart', { workflowId: workflow.id }, { workflowId: NONE })
      await same('taskComplete', { runId: secret.id, taskKey: 't1' }, { runId: NONE })
      await same('taskUpdateFields', { runId: secret.id, values: { isi: 'dibajak' } }, { runId: NONE })
      await same('approvalDecide', { runId: secret.id, taskKey: 't2', decision: 'approved' }, { runId: NONE })
      await same('commentAdd', { entityType: 'run', entityId: secret.id, body: 'x' }, { entityId: NONE })
      await same('commentAdd', { entityType: 'task_run', entityId: secret.tasks[0]!.id, body: 'x' }, { entityId: NONE })
      await same('commentAdd', { entityType: 'page', entityId: page.id, body: 'x' }, { entityId: NONE })
    }
    await expect(run(orang, 'dataSetQuery', { id: 999_999 })).resolves.toMatchObject({ ok: false, code: 'not_found', message: 'Data Set tidak ditemukan.' })

    expect([await countRows('ak_workflow_runs'), await countRows('ak_comments'), await countRows('ak_approvals')]).toEqual(before)
    expect((await data<ToolRun>(maya, 'runGet', { id: secret.id })).tasks[0]).toMatchObject({ status: 'pending', fields: [{ value: 'awal' }] })
  })

  it('hides unpublished drafts of the organization library from the user role', async () => {
    const { nadia, maya } = await world()
    const empty: WorkflowSchemaV1 = { schemaVersion: 1, roleSlots: [], tasks: [], rules: [] }
    const workflow = await post<WorkflowDetail>(nadia.cookie, '/workflows', { title: 'Draf', emoji: '', description: '', scope: 'org', folderId: null, draft: empty })
    const page = await post<PageDetail>(nadia.cookie, '/pages', { title: 'Draf SOP', scope: 'org', folderId: null, content: richFromText('x'), reviewCycleDays: null, note: '' })
    expect(await data(nadia, 'workflowGet', { id: workflow.id })).toMatchObject({ source: 'draft', publishedVersionNo: null })
    expect(await run(maya, 'workflowGet', { id: workflow.id })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await run(maya, 'pageGet', { id: page.id })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await data(maya, 'workflowList')).toMatchObject({ workflows: [] })
  })

  it('leaves the fields, values, and decisions of a task restricted to others out of a run', async () => {
    const { nadia, maya, workflow } = await office()
    const started = await data<ToolRun>(nadia, 'runStart', { workflowId: workflow.id, initialValues: { nama: 'Budi', gaji: 'Rp 25 juta' } })
    expect(started.tasks.find(task => task.key === 't_rahasia')!.fields[0]!.value).toBe('Rp 25 juta')
    expect(started.tasks[0]!.content.find(item => item.type === 'snippet')!.text).toBe('Halo Budi, gaji Rp 25 juta')

    const seen = await data<ToolRun>(maya, 'runGet', { id: started.id })
    expect(seen.tasks.map(task => task.key)).toEqual(['t_isi', 't_setuju', 't_tamu'])
    expect(seen.tasks[0]!.content.find(item => item.type === 'snippet')!.text).toBe('Halo Budi, gaji [gaji]')
    expect(JSON.stringify(seen)).not.toMatch(/25 juta|t_rahasia/)

    expect(await run(maya, 'taskUpdateFields', { runId: started.id, values: { gaji: '0' } })).toMatchObject({ ok: false, code: 'forbidden' })
    expect(await run(maya, 'taskComplete', { runId: started.id, taskKey: 't_rahasia' })).toMatchObject({ ok: false, code: 'not_found' })
    expect((await data<ToolRun>(nadia, 'runGet', { id: started.id })).tasks[3]!.fields[0]!.value).toBe('Rp 25 juta')
  })
})

describe('alurkerja tools: guests and grants (TC-13)', () => {
  /** Valid arguments for every tool, on records of a run the guest has a task in. */
  const validArgs = (at: { workflowId: number; pageId: number; dataSetId: number; run: ToolRun }): Record<string, unknown> => ({
    'alurkerja.workflowList': {}, 'alurkerja.workflowGet': { id: at.workflowId }, 'alurkerja.pageSearch': {}, 'alurkerja.pageGet': { id: at.pageId },
    'alurkerja.dataSetList': {}, 'alurkerja.dataSetQuery': { id: at.dataSetId }, 'alurkerja.runList': {}, 'alurkerja.runGet': { id: at.run.id }, 'alurkerja.myWork': {},
    'alurkerja.runStart': { workflowId: at.workflowId }, 'alurkerja.taskComplete': { runId: at.run.id, taskKey: 't_tamu' },
    'alurkerja.taskUpdateFields': { runId: at.run.id, subtasks: { taskKey: 't_tamu', done: [] } },
    'alurkerja.approvalDecide': { runId: at.run.id, taskKey: 't_setuju', decision: 'approved' },
    'alurkerja.commentAdd': { entityType: 'run', entityId: at.run.id, body: 'Halo' }, 'alurkerja.taskCreate': { title: 'Tugas' },
  })

  it('refuses a guest on every tool, even for the guest’s own task, and lets the same account in once it is a user', async () => {
    const { admin, nadia, maya, tamu, workflow, page, dataSet } = await office()
    const started = await data<ToolRun>(nadia, 'runStart', { workflowId: workflow.id, initialValues: { nama: 'Budi' } })
    await data(nadia, 'taskComplete', { runId: started.id, taskKey: 't_isi' })
    await data(maya, 'approvalDecide', { runId: started.id, taskKey: 't_setuju', decision: 'approved' })
    const args = validArgs({ workflowId: workflow.id, pageId: page.id, dataSetId: dataSet.id, run: started })
    const ids = [...tools.keys()].filter(name => name.startsWith('alurkerja.'))
    expect(Object.keys(args).sort()).toEqual(ids)

    const before = [await countRows('ak_workflow_runs'), await countRows('ak_comments'), await countRows('ak_standalone_tasks'), await countRows('ak_activity_log')]
    for (const name of ids) {
      expect(await callTool(tools, database(env), tamu.caller, name, args[name]), name).toEqual({ ok: false, code: 'forbidden', message: GUEST_ERROR })
    }
    expect([await countRows('ak_workflow_runs'), await countRows('ak_comments'), await countRows('ak_standalone_tasks'), await countRows('ak_activity_log')]).toEqual(before)
    // The guest still works on that task in the browser.
    expect((await call(`/api/alurkerja/runs/${started.id}/tasks/t_tamu/complete`, { method: 'POST', cookie: tamu.cookie })).status).toBe(200)

    await setRole(admin, tamu.id, 'user')
    expect(await run(tamu, 'myWork')).toMatchObject({ ok: true })
    await setRole(admin, tamu.id, 'guest')
    expect(await run(tamu, 'myWork')).toMatchObject({ ok: false, message: GUEST_ERROR })
  })

  it('refuses every write tool to a read grant and every read tool to a write grant, and changes nothing', async () => {
    const { nadia, workflow, page, dataSet } = await office()
    const started = await data<ToolRun>(nadia, 'runStart', { workflowId: workflow.id, initialValues: { nama: 'Budi' } })
    const args = validArgs({ workflowId: workflow.id, pageId: page.id, dataSetId: dataSet.id, run: started })
    for (const [allowed, scopes, refused] of [[READ_TOOLS, ['mcp:read'], WRITE_TOOLS], [[], ['mcp:write'], READ_TOOLS]] as [string[], McpScope[], string[]][]) {
      const caller = { ...nadia.caller, scopes }
      for (const name of refused) expect(await callTool(tools, database(env), caller, name, args[name]), name).toMatchObject({ ok: false, code: 'insufficient_scope' })
      for (const name of allowed) expect(await callTool(tools, database(env), caller, name, args[name]), name).toMatchObject({ ok: true })
    }
    expect([await countRows('ak_workflow_runs'), await countRows('ak_comments'), await countRows('ak_standalone_tasks')]).toEqual([1, 0, 0])
  })

  it('refuses forged actors and malformed arguments', async () => {
    const { nadia, maya } = await world()
    const bad: [string, unknown][] = [
      ['runStart', { workflowId: 1, startedBy: nadia.id }], ['taskCreate', { title: 'x', ownerId: nadia.id }], ['myWork', { userId: nadia.id }],
      ['approvalDecide', { runId: 1, taskKey: 't', decision: 'approved', actorId: nadia.id }],
      ['workflowGet', {}], ['workflowGet', { id: '1' }], ['pageGet', { id: 0 }], ['runGet', { id: 1.5 }],
      ['workflowList', { scope: 'semua' }], ['workflowList', { q: 'x'.repeat(101) }], ['pageSearch', { q: 1 }], ['dataSetQuery', { id: 1, limit: 501 }],
      ['runList', { status: 'done' }], ['runList', { size: 101 }], ['runList', { page: 0 }], ['runList', { assignedToMe: 'ya' }], ['myWork', { workflowId: 0 }],
      ['runStart', {}], ['runStart', { workflowId: 1, title: 5 }], ['runStart', { workflowId: 1, roleMap: { pic: { type: 'role', id: 1 } } }], ['runStart', { workflowId: 1, initialValues: [] }],
      ['taskComplete', { runId: 1 }], ['taskComplete', { runId: 1, taskKey: '' }], ['taskUpdateFields', { runId: 1 }], ['taskUpdateFields', { runId: 1, values: 'x' }],
      ['approvalDecide', { runId: 1, taskKey: 't', decision: 'maybe' }], ['approvalDecide', { runId: 1, taskKey: 't', decision: 'rejected', note: 'x'.repeat(2001) }],
      ['commentAdd', { entityType: 'user', entityId: 1, body: 'x' }], ['commentAdd', { entityType: 'run', entityId: 1, body: '  ' }],
      ['taskCreate', { title: ' ' }], ['taskCreate', { title: 'x', dueDate: 'besok' }],
    ]
    for (const [name, args] of bad) expect(await run(maya, name, args), `${name} ${JSON.stringify(args)}`).toMatchObject({ ok: false, code: 'invalid_input' })
    expect(await countRows('ak_standalone_tasks')).toBe(0)
  })

  it('holds over the real /mcp endpoint with real tokens', async () => {
    const { admin, nadia, tamu, workflow } = await office()
    expect((await saveMcp(admin, { 'mcp.enabled': true, 'mcp.baseUrl': BASE_URL, 'mcp.allowedClients': ['claude'] })).status).toBe(200)
    const mcp = (token: string, method: string, params?: unknown) => exports.default.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }))
    type Reply = { result: { isError?: boolean; tools?: { name: string }[]; content?: { text: string }[]; structuredContent?: ToolRun } }
    const start = { name: 'alurkerja.runStart', arguments: { workflowId: workflow.id, title: 'Dari agen' } }

    const reader = (await issue(nadia.id, ['mcp:read'])).accessToken
    const listed = (await (await mcp(reader, 'tools/list')).json<Reply>()).result.tools!.map(tool => tool.name)
    expect(listed.filter(name => name.startsWith('alurkerja.'))).toEqual(READ_TOOLS)
    expect((await mcp(reader, 'tools/call', start)).status).toBe(403)
    expect(await countRows('ak_workflow_runs')).toBe(0)

    const writer = (await issue(nadia.id, BOTH)).accessToken
    const { result } = await (await mcp(writer, 'tools/call', start)).json<Reply>()
    expect(result.structuredContent).toMatchObject({ title: 'Dari agen', startedBy: nadia.id })

    const guest = (await issue(tamu.id, BOTH)).accessToken
    for (const call of [{ name: 'alurkerja.runGet', arguments: { id: result.structuredContent!.id } }, start]) {
      expect((await (await mcp(guest, 'tools/call', call)).json<Reply>()).result).toMatchObject({ isError: true, content: [{ text: GUEST_ERROR }] })
    }
    expect(await countRows('ak_workflow_runs')).toBe(1)
  })
})
