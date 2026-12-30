import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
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

async function upload(target: Record<string, string | number>, name: string): Promise<FileMeta> {
  const body = new FormData()
  for (const [key, value] of Object.entries(target)) body.set(key, String(value))
  body.set('file', new File([name], name, { type: 'text/plain' }))
  const response = await exports.default.fetch(new Request(`${ORIGIN}/api/alurkerja/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body }))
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
