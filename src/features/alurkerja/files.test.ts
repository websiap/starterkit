import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import { database } from '@/server/db'
import { callTool, tools } from '@/server/tools'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { FileMeta, PageDetail, RunDetail, WorkflowDetail, WorkflowSchemaV1 } from './contract'
import { addJob } from './jobs'
import { richFromText } from './richtext'
import { runAlarm } from './scheduler'

let cookie: string
let admin: number
beforeEach(async () => {
  const boss = await bootstrapAdmin()
  cookie = boss.cookie
  admin = boss.user.id
  // The database starts empty for each test; the bucket does not.
  await env.FILES.delete((await env.FILES.list()).objects.map((o) => o.key))
})

const stub = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(stub(), (_i, state) => run(state.storage.sql))
const alarm = (at = Date.now(), files: Partial<R2Bucket> = env.FILES) => runInDurableObject(stub(), (_i, state) => runAlarm({
  sql: state.storage.sql, storage: state.storage, state, env: { ...env, FILES: files as R2Bucket }, write: async (work) => work(),
}, { clock: () => at }))

async function api<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await call(`/api/alurkerja/${path}`, { method, cookie, body })
  expect(response.status, `${method} ${path}: ${response.ok ? '' : await response.clone().text()}`).toBeLessThan(300)
  return response.json<T>()
}

async function sendFile(target: Record<string, string | number>, name: string): Promise<Response> {
  const body = new FormData()
  for (const [key, value] of Object.entries(target)) body.set(key, String(value))
  body.set('file', new File([name], name, { type: 'text/plain' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/alurkerja/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body }))
}

async function upload(target: Record<string, string | number>, name: string): Promise<FileMeta> {
  const response = await sendFile(target, name)
  expect(response.status).toBe(201)
  return response.json<FileMeta>()
}

/** The names of the files whose bytes can still be opened, once the alarm has run. */
async function left(): Promise<string[]> {
  await alarm()
  const rows = await inDb((sql) => sql.exec<{ r2_key: string; filename: string }>('SELECT r2_key, filename FROM ak_files ORDER BY id').toArray())
  const keys = (await env.FILES.list()).objects.map((o) => o.key)
  expect(keys.toSorted()).toEqual(rows.map((r) => r.r2_key).toSorted())
  return rows.map((r) => r.filename)
}

const schema = (widgets: WorkflowSchemaV1['tasks'][number]['widgets']): WorkflowSchemaV1 => ({
  schemaVersion: 1,
  roleSlots: [],
  tasks: [
    { key: 't1', title: 'Unggah', kind: 'task', isStop: false, widgets },
    { key: 't2', title: 'Setujui', kind: 'approval', isStop: false, widgets: [], approval: { mode: 'single', steps: [{ label: 'Atasan', approvers: [{ type: 'user', id: admin }] }], reopenTaskKey: 't1' } },
  ],
  rules: [],
})
const saved = (wf: WorkflowDetail, draft: WorkflowSchemaV1) => ({ folderId: null, scope: 'org', title: wf.title, emoji: '', description: '', draft })
const workflow = (draft: WorkflowSchemaV1) => api<WorkflowDetail>('workflows', 'POST', { folderId: null, scope: 'org', title: 'Kontrak', emoji: '', description: '', draft })

describe('a replaced upload of a run (TC-20)', () => {
  let run: RunDetail
  const start = (workflowId: number) => api<RunDetail>('runs', 'POST', { workflowId, title: 'Kontrak Budi', roleMap: {} })
  const send = (name: string, runId = run.id) => upload({ targetType: 'run_field', runId, taskKey: 't1', widgetKey: 'dok' }, name)
  const valueOf = (file: FileMeta) => ({ fileId: file.id, filename: file.filename, contentType: file.contentType, sizeBytes: file.sizeBytes })
  const read = () => api<RunDetail>(`runs/${run.id}`, 'GET')

  beforeEach(async () => {
    const wf = await workflow(schema([{ kind: 'field', type: 'file_upload', key: 'dok', label: 'Dokumen', required: true }]))
    await api(`workflows/${wf.id}/publish`, 'POST')
    run = await start(wf.id)
  })

  it('leaves storage after the new one is stored, and the log says so', async () => {
    await send('a.txt')
    await send('b.txt')
    const c = await send('c.txt')
    expect(await left()).toEqual(['c.txt'])
    expect((await read()).values.dok).toEqual(valueOf(c))
    expect((await call(`/api/alurkerja/files/${c.id}`, { cookie })).status).toBe(200)
    expect(await inDb((sql) => sql.exec("SELECT summary FROM ak_activity_log WHERE action = 'file.deleted' ORDER BY id").toArray().map((r) => r.summary)))
      .toEqual(['Menghapus file lama "a.txt" karena sudah diganti', 'Menghapus file lama "b.txt" karena sudah diganti'])
  })

  it('stays while another run holds it, or a page or a comment links to it', async () => {
    const a = await send('a.txt')
    const other = await start(run.workflowId)
    await api(`runs/${other.id}/values`, 'PATCH', { values: { dok: valueOf(a) } })
    const b = await send('b.txt')
    await api<PageDetail>('pages', 'POST', {
      folderId: null, scope: 'org', title: 'Panduan', reviewCycleDays: null, note: '', content: richFromText(`Lihat ${ORIGIN}/api/alurkerja/files/${b.id}`),
    })
    const c = await send('c.txt')
    await api('comments', 'POST', { entityType: 'run', entityId: run.id, body: `Lihat /api/alurkerja/files/${c.id}` })
    await send('d.txt')
    // A longer number that starts with the same digits is another file.
    await api('comments', 'POST', { entityType: 'run', entityId: run.id, body: `Bukan /api/alurkerja/files/${c.id + 1}0` })
    await send('e.txt')
    expect(await left()).toEqual(['a.txt', 'b.txt', 'c.txt', 'e.txt'])
  })

  it('stays when the task was finished or a decision was made with it', async () => {
    await send('a.txt')
    await api(`runs/${run.id}/tasks/t1/complete`, 'POST', {})
    await api(`runs/${run.id}/tasks/t1/reopen`, 'POST', {})
    await new Promise((resolve) => setTimeout(resolve, 5))
    await send('b.txt')
    await api(`runs/${run.id}/tasks/t2/approve`, 'POST', { decision: 'rejected', note: 'Salah file' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    await send('c.txt')
    await send('d.txt')
    expect(await left()).toEqual(['a.txt', 'b.txt', 'd.txt'])
  })

  it('does not come back from a page that was opened before', async () => {
    const a = await send('a.txt')
    const b = await send('b.txt')
    await api(`runs/${run.id}/values`, 'PATCH', { values: { dok: valueOf(a) } })
    expect((await read()).values.dok).toEqual(valueOf(b))
    await api(`runs/${run.id}/values`, 'PATCH', { values: { dok: null } })
    expect((await read()).values.dok).toBeNull()
  })

  it('is tried again when storage does not answer, three times, then left and logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Due in the future: the object's own alarm leaves it alone.
    await inDb((sql) => addJob(sql, 'file_delete', { keys: ['org/runs/1/a.txt'] }, Date.now() + 86_400_000))
    const away = { delete: async () => { throw new Error('R2 is away') } }
    const jobs = () => inDb((sql) => sql.exec<{ run_at: number; attempts: number }>("SELECT run_at, attempts FROM ak_jobs WHERE kind = 'file_delete'").toArray())
    for (let attempt = 1; attempt <= 3; attempt++) {
      await alarm((await jobs())[0]!.run_at, away)
      expect((await jobs())[0]!.attempts).toBe(attempt)
    }
    expect(error).not.toHaveBeenCalled()
    await alarm((await jobs())[0]!.run_at, away)
    expect(await jobs()).toEqual([])
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})

describe('a replaced attachment of a template (TC-20)', () => {
  const widget = (file: FileMeta) => ({ kind: 'content' as const, type: 'file' as const, key: 'w_file', label: 'Contoh', fileId: file.id, filename: file.filename })
  const fileOf = (wf: WorkflowDetail) => wf.draft.tasks[0]!.widgets[0]

  it('goes when the draft with the new one is saved, unless a version still shows it', async () => {
    const wf = await workflow(schema([]))
    const send = (name: string) => upload({ targetType: 'workflow_widget', workflowId: wf.id, taskKey: 't1', widgetKey: 'w_file' }, name)
    const save = (file: FileMeta) => api<WorkflowDetail>(`workflows/${wf.id}`, 'PUT', saved(wf, schema([widget(file)])))

    const a = await send('a.txt')
    await save(a)
    const b = await send('b.txt')
    expect(await left()).toEqual(['a.txt', 'b.txt']) // Not saved yet: the draft still shows a.txt.
    await save(b)
    expect(await left()).toEqual(['b.txt'])

    await api(`workflows/${wf.id}/publish`, 'POST')
    await send('c.txt') // Replaced again before the draft was saved.
    const d = await send('d.txt')
    await save(d)
    expect(await left()).toEqual(['b.txt', 'd.txt'])

    const e = await send('e.txt')
    await save(e)
    expect(await left()).toEqual(['b.txt', 'e.txt'])
    // A builder that was open all along still sends d.txt.
    expect(fileOf(await save(d))).toMatchObject({ fileId: e.id, filename: 'e.txt' })
    expect(await left()).toEqual(['b.txt', 'e.txt'])
  })
})

describe('"Hapus" on the file of a run (TC-22)', () => {
  let run: RunDetail
  const start = (title = 'Kontrak Budi') => api<RunDetail>('runs', 'POST', { workflowId: run.workflowId, title, roleMap: {} })
  const target = (runId = run.id) => ({ targetType: 'run_field', runId, taskKey: 't1', widgetKey: 'dok' })
  const send = (name: string) => upload(target(), name)
  const valueOf = (file: FileMeta) => ({ fileId: file.id, filename: file.filename, contentType: file.contentType, sizeBytes: file.sizeBytes })
  const read = (id = run.id) => api<RunDetail>(`runs/${id}`, 'GET')
  const patch = (values: Record<string, unknown>, id = run.id) => call(`/api/alurkerja/runs/${id}/values`, { method: 'PATCH', cookie, body: { values } })
  const remove = (file: FileMeta, from: number | null = run.id, who = cookie) =>
    call(`/api/alurkerja/files/${file.id}${from === null ? '' : `?runId=${from}&widgetKey=dok`}`, { method: 'DELETE', cookie: who })
  const opens = async (file: FileMeta) => (await call(`/api/alurkerja/files/${file.id}`, { cookie })).status === 200
  const LOCKED = { error: 'File pada tugas atau eksekusi yang sudah selesai tidak bisa dihapus atau diganti. Buka kembali tugasnya dulu.' }
  const text = (key: string) => ({ kind: 'field' as const, type: 'short_text' as const, key, label: key, required: false })
  const DRAFT = () => schema([{ kind: 'field', type: 'file_upload', key: 'dok', label: 'Dokumen', required: false }, text('catatan')])

  beforeEach(async () => {
    const wf = await workflow(DRAFT())
    await api(`workflows/${wf.id}/publish`, 'POST')
    run = await api<RunDetail>('runs', 'POST', { workflowId: wf.id, title: 'Kontrak Budi', roleMap: {} })
  })

  it('empties the field and removes the file that nothing else uses, with or without the field named', async () => {
    for (const from of [run.id, null]) {
      const file = await send('a.txt')
      const response = await remove(file, from)
      expect([response.status, await response.json()]).toEqual([200, { deleted: true }])
      expect((await read()).values.dok).toBeNull()
      expect(await left()).toEqual([])
    }
  })

  it.each<[string, (file: FileMeta, link: string) => Promise<unknown>]>([
    ['another run', async (file) => expect((await patch({ dok: valueOf(file) }, (await start('Lain')).id)).status).toBe(200)],
    ['a comment', (_, link) => api('comments', 'POST', { entityType: 'run', entityId: run.id, body: `Lihat ${link}` })],
    ['an SOP page', (_, link) => api('pages', 'POST', { folderId: null, scope: 'org', title: 'Panduan', reviewCycleDays: null, note: '', content: richFromText(`Lihat ${link}`) })],
    ['a workflow version', async (_, link) => {
      const widget = { kind: 'content' as const, type: 'text' as const, key: 'w_text', doc: richFromText(`Contoh ${link}`) }
      const wf = await workflow(schema([widget]))
      await api(`workflows/${wf.id}/publish`, 'POST')
      await api(`workflows/${wf.id}`, 'PUT', saved(wf, schema([]))) // Only the published version still has it.
    }],
    ['the description of a workflow', async (_, link) => {
      const wf = await workflow(schema([]))
      await api(`workflows/${wf.id}`, 'PUT', { ...saved(wf, schema([])), description: `Contoh: ${link}` })
    }],
    ['another field of the same run', (_, link) => api(`runs/${run.id}/values`, 'PATCH', { values: { catatan: link } })],
  ])('empties the field but keeps the file while %s refers to it', async (_name, refer) => {
    const file = await send('a.txt')
    await refer(file, `${ORIGIN}/api/alurkerja/files/${file.id}`)
    const response = await remove(file)
    expect([response.status, await response.json()]).toEqual([200, { deleted: false }])
    expect((await read()).values.dok).toBeNull()
    expect(await left()).toEqual(['a.txt'])
    expect(await opens(file)).toBe(true)
  })

  it('empties the field of the run where it was pressed, never that of the run the file came from', async () => {
    const file = await send('a.txt')
    const other = await start('Lain')
    expect((await remove(file, other.id)).status).toBe(404) // That field does not hold it.
    await patch({ dok: valueOf(file) }, other.id)
    expect(await (await remove(file, other.id)).json()).toEqual({ deleted: false })
    expect((await read(other.id)).values.dok).toBeNull()
    expect((await read()).values.dok).toEqual(valueOf(file))
    expect(await opens(file)).toBe(true)
  })

  it('is refused on a finished task and a finished run, and works again after the task is reopened', async () => {
    const file = await send('a.txt')
    await api(`runs/${run.id}/tasks/t1/complete`, 'POST', {})
    for (const done of ['active', 'completed']) {
      expect((await read()).status).toBe(done)
      for (const from of [run.id, null]) {
        const response = await remove(file, from)
        expect([response.status, await response.json()]).toEqual([409, LOCKED])
      }
      expect((await read()).values.dok).toEqual(valueOf(file))
      expect(await opens(file)).toBe(true)
      if (done === 'active') await api(`runs/${run.id}/tasks/t2/approve`, 'POST', { decision: 'approved', note: '' })
    }
    await api(`runs/${run.id}/tasks/t1/reopen`, 'POST', {})
    // The finished task and the decision were recorded with this file: it leaves the field, not storage.
    expect(await (await remove(file)).json()).toEqual({ deleted: false })
    expect((await read()).values.dok).toBeNull()
    expect(await left()).toEqual(['a.txt'])
  })

  it('is refused in an archived run, whose tasks are open', async () => {
    const file = await send('a.txt')
    await inDb((sql) => sql.exec("UPDATE ak_workflow_runs SET status = 'archived' WHERE id = ?", run.id))
    expect((await remove(file)).status).toBe(409)
    expect((await patch({ dok: null })).status).toBe(409)
    expect(await opens(file)).toBe(true)
  })

  it('follows the same rule through the browser API, the REST API, and MCP', async () => {
    const file = await send('a.txt')
    const other = await upload(target((await start('Lain')).id), 'b.txt')
    const { token } = await (await call('/api/admin/alurkerja/api-keys', { method: 'POST', cookie, body: { name: 'ERP', write: true } })).json<{ token: string }>()
    const rest = (values: unknown) => exports.default.fetch(new Request(`${ORIGIN}/api/v1/runs/${run.id}`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ values }),
    }))
    const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
    const mcp = (values: unknown) => callTool(tools, database(env), { user, grantId: 1, scopes: ['mcp:read', 'mcp:write'] }, 'alurkerja.taskUpdateFields', { runId: run.id, values })

    await api(`runs/${run.id}/tasks/t1/complete`, 'POST', {})
    for (const dok of [null, valueOf(other)]) {
      expect((await patch({ dok })).status).toBe(409)
      expect((await rest({ dok })).status).toBe(409)
      expect(await mcp({ dok })).toMatchObject({ ok: false, message: LOCKED.error })
    }
    // The browser sends all fields of the task along: the same file is no change.
    expect((await patch({ dok: valueOf(file), catatan: 'x' })).status).toBe(200)
    expect((await read()).values).toMatchObject({ dok: valueOf(file), catatan: 'x' })

    // While the task is open these only empty the field: the file itself stays until "Hapus" or the next upload.
    await api(`runs/${run.id}/tasks/t1/reopen`, 'POST', {})
    expect((await rest({ dok: null })).status).toBe(200)
    expect((await read()).values.dok).toBeNull()
    expect(await opens(file)).toBe(true)
  })

  it('has no way around it by uploading another file into a finished task', async () => {
    const file = await send('a.txt')
    await api(`runs/${run.id}/tasks/t1/complete`, 'POST', {})
    const response = await sendFile(target(), 'b.txt')
    expect([response.status, await response.json()]).toEqual([409, LOCKED])
    expect((await read()).values.dok).toEqual(valueOf(file))
    expect(await left()).toEqual(['a.txt'])

    // A finished task without a file takes one, and then keeps it.
    const late = await start('Susulan')
    await api(`runs/${late.id}/tasks/t1/complete`, 'POST', {})
    const added = await upload(target(late.id), 'c.txt')
    expect((await remove(added, late.id)).status).toBe(409)
    expect((await sendFile(target(late.id), 'd.txt')).status).toBe(409)
    expect(await left()).toEqual(['a.txt', 'c.txt'])
  })

  it('leaves who may do it as it was', async () => {
    const file = await send('a.txt')
    const outsider = await accountSession(cookie, 'orang', 'member')
    const { userId } = await (await call('/api/alurkerja/me', { cookie: outsider })).json<{ userId: number }>()
    await call(`/api/admin/alurkerja/members/${userId}`, { method: 'PATCH', cookie, body: { orgRole: 'guest' } })
    expect((await remove(file, run.id, outsider)).status).toBe(404)
    expect((await remove(file, null, outsider)).status).toBe(404)
    expect((await call(`/api/alurkerja/files/${file.id}?runId=x`, { method: 'DELETE', cookie })).status).toBe(400)
    expect(await opens(file)).toBe(true)
  })
})

describe('deleting the file of a template (TC-22)', () => {
  it('is refused while a draft or a version shows it', async () => {
    const wf = await workflow(schema([]))
    const file = await upload({ targetType: 'workflow_widget', workflowId: wf.id, taskKey: 't1', widgetKey: 'w_file' }, 'a.txt')
    const status = async () => (await call(`/api/alurkerja/files/${file.id}`, { method: 'DELETE', cookie })).status
    await api(`workflows/${wf.id}`, 'PUT', saved(wf, schema([{ kind: 'content', type: 'file', key: 'w_file', label: 'Contoh', fileId: file.id, filename: 'a.txt' }])))
    expect(await status()).toBe(409)
    expect(await left()).toEqual(['a.txt'])
    await api(`workflows/${wf.id}`, 'PUT', saved(wf, schema([])))
    expect(await status()).toBe(200)
    expect(await left()).toEqual([])
  })
})
