import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { ListPage } from '@/features/list/contract'
import type {
  ActivityLogItem,
  CommentItem,
  DataSetDetail,
  DataSetSummary,
  FileMeta,
  GlobalSearchPayload,
  NotificationsPayload,
  OrgGroup,
  OrgMembership,
  PageDetail,
  ReportRunRow,
  RunDetail,
  SavedView,
  WorkflowDetail,
  WorkflowSchemaV1,
} from './contract'
import type { LiveEvent } from './realtime'
import { richFromText } from './richtext'

async function createMemberWithRole(adminCookie: string, username: string, orgRole: 'builder' | 'user' | 'guest') {
  const cookie = await accountSession(adminCookie, username, 'member')
  const me = await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()
  if (orgRole !== 'user') {
    const res = await call(`/api/admin/alurkerja/members/${me.userId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole },
    })
    expect(res.status).toBe(200)
  }
  return { id: me.userId, cookie }
}

async function uploadMultipart(cookie: string, form: FormData) {
  return exports.default.fetch(
    new Request(`${ORIGIN}/api/alurkerja/files`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: cookie },
      body: form,
    }),
  )
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

async function listenLive(cookie: string) {
  const res = await call('/api/alurkerja/live', {
    cookie,
    headers: { Upgrade: 'websocket', Origin: ORIGIN },
  })
  expect(res.status).toBe(101)
  const ws = res.webSocket!
  ws.accept()
  const events: LiveEvent[] = []
  ws.addEventListener('message', (event) => {
    events.push(JSON.parse(String(event.data)) as LiveEvent)
  })
  return { ws, events }
}

describe('AlurKerja Phase 3 — R2 Files, Data Sets, Reports, Realtime Collaboration & Activity Log (TC-09..TC-12)', () => {
  it('validates R2 file uploads (MIME/magic/size), enforces authorized downloads (404), and cleans up on userDeleted (TC-09)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const member = await createMemberWithRole(adminCookie, 'siti', 'user')
    const guest = await createMemberWithRole(adminCookie, 'tamu', 'guest')
    const outsider = await createMemberWithRole(adminCookie, 'luar', 'user')

    // Lower max upload setting to 1 MB for size test
    const settingRes = await call('/api/admin/settings/alurkerja', {
      method: 'PUT',
      cookie: adminCookie,
      body: { changes: { 'alurkerja.maxUploadMb': 1 } },
    })
    expect(settingRes.status).toBe(200)

    // Create private workflow for `member` so R2 key lives under `users/<member.id>/...`
    const privWfRes = await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: member.cookie,
      body: {
        folderId: null,
        scope: 'private',
        title: 'SOP Pribadi Siti',
        emoji: '📄',
        description: '',
        draft: {
          schemaVersion: 1,
          roleSlots: [],
          tasks: [{ key: 't1', title: 'Lampiran', kind: 'task', isStop: false, widgets: [] }],
          rules: [],
        },
      },
    })
    expect(privWfRes.status).toBe(201)
    const privWf = await privWfRes.json<WorkflowDetail>()

    // 1. Valid PNG upload to private workflow widget
    const goodForm = new FormData()
    goodForm.set('targetType', 'workflow_widget')
    goodForm.set('workflowId', String(privWf.id))
    goodForm.set('widgetKey', 'w_file')
    goodForm.set('file', new File([PNG_BYTES], 'panduan.png', { type: 'image/png' }))
    const upGood = await uploadMultipart(member.cookie, goodForm)
    expect(upGood.status).toBe(201)
    const privFile = await upGood.json<FileMeta>()
    expect(privFile.filename).toBe('panduan.png')

    // Owner & admin can download; unrelated user gets 404
    const dlOwner = await call(`/api/alurkerja/files/${privFile.id}`, { cookie: member.cookie })
    expect(dlOwner.status).toBe(200)
    expect(dlOwner.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(new Uint8Array(await dlOwner.arrayBuffer())).toEqual(PNG_BYTES)

    expect((await call(`/api/alurkerja/files/${privFile.id}`, { cookie: outsider.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/files/${privFile.id}`, { cookie: guest.cookie })).status).toBe(404)

    // 2. Reject HTML/SVG, spoofed PNG magic bytes, empty file, and > 1 MB file
    const badHtml = new FormData()
    badHtml.set('targetType', 'workflow_widget')
    badHtml.set('workflowId', String(privWf.id))
    badHtml.set('widgetKey', 'w_file')
    badHtml.set('file', new File(['<script>alert(1)</script>'], 'xss.html', { type: 'text/html' }))
    const resHtml = await uploadMultipart(member.cookie, badHtml)
    expect(resHtml.status).toBe(400)
    expect((await resHtml.json<{ error: string }>()).error).toBe('Ukuran atau jenis file tidak didukung.')

    const spoofPng = new FormData()
    spoofPng.set('targetType', 'workflow_widget')
    spoofPng.set('workflowId', String(privWf.id))
    spoofPng.set('widgetKey', 'w_file')
    spoofPng.set('file', new File(['not-a-png-header'], 'fake.png', { type: 'image/png' }))
    const resSpoof = await uploadMultipart(member.cookie, spoofPng)
    expect(resSpoof.status).toBe(400)
    expect((await resSpoof.json<{ error: string }>()).error).toBe('Ukuran atau jenis file tidak didukung.')

    const bigForm = new FormData()
    bigForm.set('targetType', 'workflow_widget')
    bigForm.set('workflowId', String(privWf.id))
    bigForm.set('widgetKey', 'w_file')
    bigForm.set('file', new File([new Uint8Array(1024 * 1024 + 100)], 'besar.txt', { type: 'text/plain' }))
    const resBig = await uploadMultipart(member.cookie, bigForm)
    expect(resBig.status).toBe(413)
    expect((await resBig.json<{ error: string }>()).error).toBe('Ukuran atau jenis file tidak didukung.')

    // 3. Org workflow with `file` widget + `file_upload` field assigned to `guest`
    const orgWfRes = await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        folderId: null,
        scope: 'org',
        title: 'Verifikasi Berkas',
        emoji: '📎',
        description: '',
        draft: {
          schemaVersion: 1,
          roleSlots: [{ key: 'pemohon', label: 'Pemohon' }],
          tasks: [
            {
              key: 't1',
              title: 'Unggah KTP',
              kind: 'task',
              isStop: false,
              roleSlotKey: 'pemohon',
              widgets: [
                { kind: 'field', type: 'file_upload', key: 'dok_ktp', label: 'Dokumen KTP', required: true },
              ],
            },
          ],
          rules: [],
        } satisfies WorkflowSchemaV1,
      },
    })
    const orgWf = await orgWfRes.json<WorkflowDetail>()
    expect((await call(`/api/alurkerja/workflows/${orgWf.id}/publish`, { method: 'POST', cookie: adminCookie })).status).toBe(200)

    const runRes = await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        workflowId: orgWf.id,
        title: 'Verifikasi Tamu',
        roleMap: { pemohon: { type: 'user', id: guest.id } },
      },
    })
    const run = await runRes.json<RunDetail>()

    // Required `file_upload` blocks task completion until uploaded
    const completeBefore = await call(`/api/alurkerja/runs/${run.id}/tasks/t1/complete`, {
      method: 'POST',
      cookie: guest.cookie,
      body: {},
    })
    expect(completeBefore.status).toBe(400)
    expect((await completeBefore.json<{ error: string }>()).error).toBe('Lengkapi semua isian wajib sebelum menyelesaikan tugas.')

    // Guest uploads PDF to assigned task's `file_upload` field
    const runFileForm = new FormData()
    runFileForm.set('targetType', 'run_field')
    runFileForm.set('runId', String(run.id))
    runFileForm.set('taskKey', 't1')
    runFileForm.set('widgetKey', 'dok_ktp')
    runFileForm.set('file', new File([PDF_BYTES], 'ktp.pdf', { type: 'application/pdf' }))
    const upRun = await uploadMultipart(guest.cookie, runFileForm)
    expect(upRun.status).toBe(201)
    const runFile = await upRun.json<FileMeta>()

    // Assigned guest & admin can download; outsider gets 404
    expect((await call(`/api/alurkerja/files/${runFile.id}`, { cookie: guest.cookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/files/${runFile.id}`, { cookie: adminCookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/files/${runFile.id}`, { cookie: outsider.cookie })).status).toBe(404)

    // Now completing the task succeeds
    const completeAfter = await call(`/api/alurkerja/runs/${run.id}/tasks/t1/complete`, {
      method: 'POST',
      cookie: guest.cookie,
      body: {},
    })
    expect(completeAfter.status).toBe(200)

    // 4. An account with work stays, and so do its files; an object left behind by an account without work goes with it.
    const remove = (id: number) => call(`/api/admin/users/${id}`, { method: 'DELETE', cookie: adminCookie })
    const objects = async (id: number) => (await env.FILES.list({ prefix: `users/${id}/` })).objects.length
    expect((await remove(member.id)).status).toBe(409)
    expect(await objects(member.id)).toBe(1)
    await env.FILES.put(`users/${outsider.id}/sisa.txt`, 'x')
    expect((await remove(outsider.id)).status).toBe(200)
    expect(await objects(outsider.id)).toBe(0)
  })

  it('validates Data Set CSV/TSV import and serves live Dropdown lookup options (TC-10)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const builder = await createMemberWithRole(adminCookie, 'raka', 'builder')
    const guest = await createMemberWithRole(adminCookie, 'tamu', 'guest')

    // Builder creates Data Set
    const createDs = await call('/api/alurkerja/datasets', {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        name: 'Daftar Divisi',
        description: 'Divisi & email lead',
        columns: [
          { key: 'kode', label: 'Kode', type: 'text', required: true },
          { key: 'divisi', label: 'Divisi', type: 'text', required: true },
          { key: 'email_lead', label: 'Email Lead', type: 'email', required: true },
          { key: 'kuota', label: 'Kuota', type: 'number' },
          { key: 'aktif_sejak', label: 'Aktif Sejak', type: 'date' },
          { key: 'status', label: 'Status', type: 'select', options: ['Aktif', 'Nonaktif'] },
          { key: 'wiki', label: 'Wiki', type: 'url' },
        ],
      },
    })
    expect(createDs.status).toBe(201)
    const ds = await createDs.json<DataSetSummary>()

    // Guest gets 404 on Data Set routes
    expect((await call('/api/alurkerja/datasets', { cookie: guest.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/datasets/${ds.id}`, { cookie: guest.cookie })).status).toBe(404)

    // Preview import catches invalid email, number, date, select, URL
    const previewRes = await call(`/api/alurkerja/datasets/${ds.id}/import`, {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        mode: 'preview',
        records: [
          { kode: 'ENG', divisi: 'Engineering', email_lead: 'bukan-email', kuota: 'abc', aktif_sejak: '20-12-2026', status: 'Pending', wiki: 'ftp://bad' },
        ],
      },
    })
    expect(previewRes.status).toBe(200)
    const { issues } = await previewRes.json<{ issues: { row: number; field?: string; message: string }[] }>()
    expect(issues.length).toBeGreaterThanOrEqual(5)

    // Commit valid rows atomically
    const commitRes = await call(`/api/alurkerja/datasets/${ds.id}/import`, {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        mode: 'commit',
        records: [
          { kode: 'ENG', divisi: 'Engineering', email_lead: 'lead@contoh.id', kuota: '15', aktif_sejak: '2026-01-10', status: 'Aktif', wiki: 'https://wiki.contoh.id/eng' },
          { kode: 'OPS', divisi: 'Operasional', email_lead: 'ops@contoh.id', kuota: '8', aktif_sejak: '2026-02-01', status: 'Aktif', wiki: '' },
        ],
      },
    })
    expect(commitRes.status).toBe(201)
    expect((await commitRes.json<{ inserted: number }>()).inserted).toBe(2)

    // Export CSV contains rows
    const csvRes = await call(`/api/alurkerja/datasets/${ds.id}/export`, { cookie: builder.cookie })
    expect(csvRes.status).toBe(200)
    const csvText = await csvRes.text()
    expect(csvText).toContain('Engineering')
    expect(csvText).toContain('Operasional')

    // Workflow dropdown bound to Data Set lookup
    const wfRes = await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        folderId: null,
        scope: 'org',
        title: 'Onboarding Karyawan',
        emoji: '👋',
        description: '',
        draft: {
          schemaVersion: 1,
          roleSlots: [{ key: 'pic', label: 'PIC' }],
          tasks: [
            {
              key: 't1',
              title: 'Pilih Divisi',
              kind: 'task',
              isStop: false,
              roleSlotKey: 'pic',
              widgets: [
                {
                  kind: 'field',
                  type: 'dropdown',
                  key: 'divisi_tujuan',
                  label: 'Divisi Tujuan',
                  required: true,
                  dataSetLookup: { dataSetId: ds.id, columnKey: 'divisi' },
                },
              ],
            },
          ],
          rules: [],
        } satisfies WorkflowSchemaV1,
      },
    })
    expect(wfRes.status).toBe(201)
    const wf = await wfRes.json<WorkflowDetail>()
    expect((await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: builder.cookie })).status).toBe(200)

    const runRes = await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        workflowId: wf.id,
        title: 'Onboarding Budi',
        roleMap: { pic: { type: 'user', id: guest.id } },
      },
    })
    const run = await runRes.json<RunDetail>()
    expect(run.lookupOptions.divisi_tujuan).toEqual(['Engineering', 'Operasional'])

    // Guest assigned to run sees lookupOptions & can pick valid value; invalid value rejected
    const guestRun = await (await call(`/api/alurkerja/runs/${run.id}`, { cookie: guest.cookie })).json<RunDetail>()
    expect(guestRun.lookupOptions.divisi_tujuan).toEqual(['Engineering', 'Operasional'])

    const badVal = await call(`/api/alurkerja/runs/${run.id}/values`, {
      method: 'PATCH',
      cookie: guest.cookie,
      body: { values: { divisi_tujuan: 'Divisi Fiktif' } },
    })
    expect(badVal.status).toBe(400)

    // Adding a new row to Data Set immediately invalidates cache and appears in lookup
    const addRowRes = await call(`/api/alurkerja/datasets/${ds.id}/rows`, {
      method: 'POST',
      cookie: builder.cookie,
      body: { data: { kode: 'FIN', divisi: 'Keuangan', email_lead: 'fin@contoh.id', status: 'Aktif' } },
    })
    expect(addRowRes.status).toBe(201)

    const okVal = await call(`/api/alurkerja/runs/${run.id}/values`, {
      method: 'PATCH',
      cookie: guest.cookie,
      body: { values: { divisi_tujuan: 'Keuangan' } },
    })
    expect(okVal.status).toBe(200)

    const detail = await (await call(`/api/alurkerja/datasets/${ds.id}?q=keuangan`, { cookie: builder.cookie })).json<DataSetDetail>()
    expect(detail.rows.length).toBe(1)
  })

  it('filters/sorts Reports via ListSpec + ak_task_assignees, manages Saved Views, and exports matching CSV (TC-11)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const alice = await createMemberWithRole(adminCookie, 'alice', 'user')
    const bob = await createMemberWithRole(adminCookie, 'bob', 'user')
    const guest = await createMemberWithRole(adminCookie, 'tamu', 'guest')

    // Group containing alice
    const grpRes = await call('/api/admin/alurkerja/groups', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Tim Audit', description: '', memberIds: [alice.id] },
    })
    const grp = await grpRes.json<OrgGroup>()

    // Create & publish workflow with custom field `klien`
    const wfRes = await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        folderId: null,
        scope: 'org',
        title: 'Audit Klien',
        emoji: '📊',
        description: '',
        draft: {
          schemaVersion: 1,
          roleSlots: [{ key: 'auditor', label: 'Auditor' }],
          tasks: [
            {
              key: 't1',
              title: 'Cek Dokumen',
              kind: 'task',
              isStop: false,
              roleSlotKey: 'auditor',
              widgets: [{ kind: 'field', type: 'short_text', key: 'klien', label: 'Nama Klien' }],
            },
          ],
          rules: [],
        } satisfies WorkflowSchemaV1,
      },
    })
    const wf = await wfRes.json<WorkflowDetail>()
    expect((await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: adminCookie })).status).toBe(200)

    // Run 1: assigned to Tim Audit (group -> alice), completed, formula-like field value to test CSV neutralization
    const r1 = await (await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        workflowId: wf.id,
        title: 'Audit PT Alpha',
        roleMap: { auditor: { type: 'group', id: grp.id } },
        initialValues: { klien: '=SUM(A1:A2)' },
      },
    })).json<RunDetail>()
    expect((await call(`/api/alurkerja/runs/${r1.id}/tasks/t1/complete`, { method: 'POST', cookie: alice.cookie, body: {} })).status).toBe(200)

    // Run 2: assigned to bob, stays active
    await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        workflowId: wf.id,
        title: 'Audit PT Beta',
        roleMap: { auditor: { type: 'user', id: bob.id } },
        initialValues: { klien: 'PT Beta Nusantara' },
      },
    })

    // Guest gets 404 on reports & saved views
    expect((await call('/api/alurkerja/reports', { cookie: guest.cookie })).status).toBe(404)
    expect((await call('/api/alurkerja/saved-views', { cookie: guest.cookie })).status).toBe(404)

    // Admin filters by status=completed & extracts custom field `klien`
    const repCompleted = await (
      await call(`/api/alurkerja/reports?status=completed&workflowId=${wf.id}&fields=klien`, { cookie: adminCookie })
    ).json<ListPage<ReportRunRow>>()
    expect(repCompleted.total).toBe(1)
    expect(repCompleted.items[0]!.title).toBe('Audit PT Alpha')
    expect(repCompleted.items[0]!.fields.klien).toBe('=SUM(A1:A2)')

    // Alice filters `assigned=me` (resolved via group in ak_task_assignees!)
    const repAlice = await (
      await call('/api/alurkerja/reports?assigned=me', { cookie: alice.cookie })
    ).json<ListPage<ReportRunRow>>()
    expect(repAlice.total).toBe(1)
    expect(repAlice.items[0]!.title).toBe('Audit PT Alpha')

    // CSV export matches active filter and neutralizes leading `=`
    const exportRes = await call(`/api/alurkerja/reports/export?status=completed&workflowId=${wf.id}&fields=klien`, {
      cookie: adminCookie,
    })
    expect(exportRes.status).toBe(200)
    const csv = await exportRes.text()
    expect(csv).toContain('Audit PT Alpha')
    expect(csv).not.toContain('Audit PT Beta')
    expect(csv).toContain("'=SUM(A1:A2)")

    // Saved Views: private view isolated, org view refused for `user`
    const userOrgView = await call('/api/alurkerja/saved-views', {
      method: 'POST',
      cookie: alice.cookie,
      body: { scope: 'org', name: 'Org View', queryString: 'status=active', columns: [] },
    })
    expect(userOrgView.status).toBe(403)

    const alicePrivRes = await call('/api/alurkerja/saved-views', {
      method: 'POST',
      cookie: alice.cookie,
      body: { scope: 'private', name: 'Audit Saya', queryString: 'assigned=me', columns: ['klien'] },
    })
    expect(alicePrivRes.status).toBe(201)
    const aliceView = await alicePrivRes.json<SavedView>()

    // Bob cannot see or delete Alice's private view
    const bobViews = await (await call('/api/alurkerja/saved-views', { cookie: bob.cookie })).json<{ views: SavedView[] }>()
    expect(bobViews.views.some((v) => v.id === aliceView.id)).toBe(false)
    expect((await call(`/api/alurkerja/saved-views/${aliceView.id}`, { method: 'DELETE', cookie: bob.cookie })).status).toBe(404)
  })

  it('broadcasts realtime WebSocket invalidations without leaking content, enforces comments/notifications/search/activity log (TC-12)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const assignee = await createMemberWithRole(adminCookie, 'nina', 'user')
    const outsider = await createMemberWithRole(adminCookie, 'deni', 'user')
    const guest = await createMemberWithRole(adminCookie, 'tamu', 'guest')

    // Reject anonymous & cross-origin WS upgrades
    expect((await call('/api/alurkerja/live', { headers: { Upgrade: 'websocket', Origin: ORIGIN } })).status).toBe(401)
    expect(
      (await call('/api/alurkerja/live', { cookie: adminCookie, headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } })).status,
    ).toBe(403)

    // Create published workflow, SOP page, Data Set, and a Run assigned to `assignee`
    const wf = await (await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        folderId: null,
        scope: 'org',
        title: 'Onboarding Rahasia',
        emoji: '🔒',
        description: 'Proses internal',
        draft: {
          schemaVersion: 1,
          roleSlots: [{ key: 'pic', label: 'PIC' }],
          tasks: [{ key: 't1', title: 'Cek', kind: 'task', isStop: false, roleSlotKey: 'pic', widgets: [] }],
          rules: [],
        },
      },
    })).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: adminCookie })

    const page = await (await call('/api/alurkerja/pages', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        folderId: null,
        scope: 'org',
        title: 'Panduan Rahasia SOP',
        content: richFromText('Isi panduan'),
        reviewCycleDays: 90,
        note: 'Awal',
      },
    })).json<PageDetail>()
    await call(`/api/alurkerja/pages/${page.id}/publish`, { method: 'POST', cookie: adminCookie })

    const run = await (await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        workflowId: wf.id,
        title: 'Eksekusi Rahasia #1',
        roleMap: { pic: { type: 'user', id: assignee.id } },
      },
    })).json<RunDetail>()

    // Open live sockets for admin, assignee, and outsider
    const adminSock = await listenLive(adminCookie)
    const assigneeSock = await listenLive(assignee.cookie)
    const outsiderSock = await listenLive(outsider.cookie)
    await settle()
    expect(assigneeSock.events[0]).toEqual({ t: 'ready' })

    // Admin posts comment on run
    const secretText = 'Catatan sangat rahasia XYZ-999'
    const cRes = await call('/api/alurkerja/comments', {
      method: 'POST',
      cookie: adminCookie,
      body: { entityType: 'run', entityId: run.id, body: secretText },
    })
    expect(cRes.status).toBe(201)
    const comment = await cRes.json<CommentItem>()
    await settle()

    // Assignee receives short invalidation + notification count; outsider receives NOTHING; secret text NEVER in WS frame
    expect(assigneeSock.events.some((e) => e.t === 'comments' && e.entityType === 'run' && e.entityId === run.id)).toBe(true)
    expect(assigneeSock.events.some((e) => e.t === 'notifications' && e.unread >= 1)).toBe(true)
    expect(outsiderSock.events.filter((e) => e.t !== 'ready')).toEqual([])
    expect(JSON.stringify(assigneeSock.events)).not.toContain(secretText)

    // Outsider cannot read comments (404); assignee cannot delete admin's comment (403)
    expect((await call(`/api/alurkerja/comments?entityType=run&entityId=${run.id}`, { cookie: outsider.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/comments/${comment.id}`, { method: 'DELETE', cookie: assignee.cookie })).status).toBe(403)

    // Assignee sees notification and marks all read
    const notifBefore = await (await call('/api/alurkerja/notifications', { cookie: assignee.cookie })).json<NotificationsPayload>()
    expect(notifBefore.unread).toBeGreaterThanOrEqual(1)
    const markRes = await call('/api/alurkerja/notifications/read', { method: 'POST', cookie: assignee.cookie, body: {} })
    expect(markRes.status).toBe(200)
    expect((await markRes.json<{ unread: number }>()).unread).toBe(0)

    // Global search: assignee sees workflow, page, and assigned run; guest sees none of them
    const searchMember = await (await call('/api/alurkerja/search?q=Rahasia', { cookie: assignee.cookie })).json<GlobalSearchPayload>()
    expect(searchMember.items.some((i) => i.kind === 'workflow')).toBe(true)
    expect(searchMember.items.some((i) => i.kind === 'page')).toBe(true)
    expect(searchMember.items.some((i) => i.kind === 'run')).toBe(true)

    const searchGuest = await (await call('/api/alurkerja/search?q=Rahasia', { cookie: guest.cookie })).json<GlobalSearchPayload>()
    expect(searchGuest.items).toEqual([])

    // Append-only Activity Log: admin only (403 for member), contains recent actions
    expect((await call('/api/admin/alurkerja/activity', { cookie: assignee.cookie })).status).toBe(403)
    const activityRes = await call('/api/admin/alurkerja/activity', { cookie: adminCookie })
    expect(activityRes.status).toBe(200)
    const activityPage = await activityRes.json<ListPage<ActivityLogItem>>()
    expect(activityPage.total).toBeGreaterThanOrEqual(4)
    expect(activityPage.items.some((a) => a.action === 'comment.created')).toBe(true)
    expect(activityPage.items.some((a) => a.action === 'run.started')).toBe(true)

    for (const sock of [adminSock, assigneeSock, outsiderSock]) sock.ws.close()
  })
})
