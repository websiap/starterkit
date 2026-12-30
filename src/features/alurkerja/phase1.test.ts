import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { database } from '@/server/db'
import type {
  Folder,
  LibraryPayload,
  MyWorkPayload,
  OrgGroup,
  OrgMembership,
  RunDetail,
  StandaloneTask,
  WorkflowDetail,
  WorkflowSchemaV1,
} from './contract'
import { computeDueAt, dueBucket, isoDateInTimezone, zonedToUtcMs } from './dates'
import { parseRichDoc, richFromText } from './richtext'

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

function sampleSchema(): WorkflowSchemaV1 {
  return {
    schemaVersion: 1,
    roleSlots: [{ key: 'hr', label: 'HR & GA' }, { key: 'it', label: 'IT Support' }],
    runDueRule: { anchor: 'run_start', offsetValue: 5, offsetUnit: 'business_days' },
    tasks: [
      {
        key: 't1',
        title: 'Verifikasi Data',
        kind: 'task',
        isStop: true,
        roleSlotKey: 'hr',
        dueRule: { anchor: 'run_start', offsetValue: 1, offsetUnit: 'business_days' },
        widgets: [
          { kind: 'content', type: 'text', key: 'w_intro', doc: richFromText('Periksa KTP dan kontrak.') },
          { kind: 'field', type: 'short_text', key: 'nama_lengkap', label: 'Nama lengkap', required: true },
          { kind: 'field', type: 'date', key: 'tanggal_masuk', label: 'Tanggal masuk', required: true },
          { kind: 'field', type: 'dropdown', key: 'tipe_kerja', label: 'Tipe kerja', options: ['WFO', 'Remote'] },
        ],
      },
      {
        key: 't2',
        title: 'Siapkan Laptop',
        kind: 'task',
        isStop: false,
        roleSlotKey: 'it',
        dueRule: { anchor: 'task_completed', anchorKey: 't1', offsetValue: 2, offsetUnit: 'business_days' },
        widgets: [
          {
            kind: 'content',
            type: 'subtasks',
            key: 'w_sub',
            label: 'Checklist perangkat',
            items: [{ key: 'os', label: 'Install OS' }, { key: 'mail', label: 'Buat email' }],
          },
          { kind: 'field', type: 'email', key: 'email_kantor', label: 'Email kantor', required: true },
        ],
      },
      {
        key: 't3',
        title: 'Orientasi Hari Pertama',
        kind: 'task',
        isStop: false,
        roleSlotKey: 'hr',
        dueRule: { anchor: 'date_field', anchorKey: 'tanggal_masuk', offsetValue: 1, offsetUnit: 'business_days' },
        widgets: [
          { kind: 'content', type: 'embed', key: 'w_vid', url: 'https://www.youtube.com/embed/dQw4w9WgXcQ' },
        ],
      },
    ],
    rules: [],
  }
}

describe('AlurKerja Phase 1 — Library, Builder, Runs & My Work (TC-02..TC-05)', () => {
  it('enforces private folder/workflow isolation, non-empty folder guard, cycle prevention, and guest isolation (TC-02)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const builder = await createMemberWithRole(adminCookie, 'nadia', 'builder')
    const staff = await createMemberWithRole(adminCookie, 'rina', 'user')
    const guest = await createMemberWithRole(adminCookie, 'andi', 'guest')

    // Builder creates org folder + subfolder + private folder + private workflow
    const orgFolderRes = await call('/api/alurkerja/folders', {
      method: 'POST',
      cookie: builder.cookie,
      body: { name: 'SDM', scope: 'org', parentId: null },
    })
    expect(orgFolderRes.status).toBe(201)
    const orgFolder = await orgFolderRes.json<Folder>()

    const childFolderRes = await call('/api/alurkerja/folders', {
      method: 'POST',
      cookie: builder.cookie,
      body: { name: 'Rekrutmen', scope: 'org', parentId: orgFolder.id },
    })
    expect(childFolderRes.status).toBe(201)
    const childFolder = await childFolderRes.json<Folder>()

    // Moving orgFolder into its own child must fail (cycle guard)
    const cycleRes = await call(`/api/alurkerja/folders/${orgFolder.id}`, {
      method: 'PUT',
      cookie: builder.cookie,
      body: { name: 'SDM', scope: 'org', parentId: childFolder.id },
    })
    expect(cycleRes.status).toBe(400)
    expect((await cycleRes.json<{ error: string }>()).error).toBe('Folder tidak dapat dipindahkan ke dalam dirinya sendiri.')

    // Deleting non-empty folder fails with exact SPEC error
    const delNonEmpty = await call(`/api/alurkerja/folders/${orgFolder.id}`, {
      method: 'DELETE',
      cookie: builder.cookie,
    })
    expect(delNonEmpty.status).toBe(400)
    expect((await delNonEmpty.json<{ error: string }>()).error).toBe(
      'Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu.',
    )

    // Private folder + private workflow created by builder
    const privFolder = await (
      await call('/api/alurkerja/folders', {
        method: 'POST',
        cookie: builder.cookie,
        body: { name: 'Draft Pribadi Nadia', scope: 'private', parentId: null },
      })
    ).json<Folder>()

    const privWf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: builder.cookie,
        body: {
          title: 'SOP Pribadi',
          emoji: '📝',
          description: 'Khusus Nadia',
          scope: 'private',
          folderId: privFolder.id,
          draft: sampleSchema(),
        },
      })
    ).json<WorkflowDetail>()

    // Another non-admin user cannot see private workflow or private folder (404)
    expect((await call(`/api/alurkerja/workflows/${privWf.id}`, { cookie: staff.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/folders/${privFolder.id}`, { method: 'DELETE', cookie: staff.cookie })).status).toBe(404)
    const staffLib = await (await call('/api/alurkerja/library', { cookie: staff.cookie })).json<LibraryPayload>()
    expect(staffLib.folders.some((f) => f.id === privFolder.id)).toBe(false)
    expect(staffLib.workflows.some((w) => w.id === privWf.id)).toBe(false)

    // Admin CAN see private items
    expect((await call(`/api/alurkerja/workflows/${privWf.id}`, { cookie: adminCookie })).status).toBe(200)

    // Org workflow (draft) visible to builder, NOT yet visible to regular user until published
    const orgWf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: builder.cookie,
        body: {
          title: 'Onboarding Karyawan',
          emoji: '👋',
          description: 'SOP onboarding',
          scope: 'org',
          folderId: orgFolder.id,
          draft: sampleSchema(),
        },
      })
    ).json<WorkflowDetail>()

    expect((await call(`/api/alurkerja/workflows/${orgWf.id}`, { cookie: staff.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/workflows/${orgWf.id}/publish`, { method: 'POST', cookie: builder.cookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/workflows/${orgWf.id}`, { cookie: staff.cookie })).status).toBe(200)

    // Guest is completely blocked from library and starting runs
    expect((await call('/api/alurkerja/library', { cookie: guest.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/workflows/${orgWf.id}`, { cookie: guest.cookie })).status).toBe(404)
    expect(
      (
        await call('/api/alurkerja/runs', {
          method: 'POST',
          cookie: guest.cookie,
          body: { workflowId: orgWf.id, title: 'Coba Guest', roleMap: {} },
        })
      ).status,
    ).toBe(403)

    // Start two runs: one assigns guest via group on role slot 'it', one does not assign guest
    const extGroup = await (
      await call('/api/admin/alurkerja/groups', {
        method: 'POST',
        cookie: adminCookie,
        body: { name: 'Vendor Eksternal', description: '', memberIds: [guest.id] },
      })
    ).json<OrgGroup>()

    const runShared = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: builder.cookie,
        body: {
          workflowId: orgWf.id,
          title: 'Onboarding Sari',
          roleMap: { hr: { type: 'user', id: staff.id }, it: { type: 'group', id: extGroup.id } },
        },
      })
    ).json<RunDetail>()

    const runUnshared = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: builder.cookie,
        body: {
          workflowId: orgWf.id,
          title: 'Onboarding Rahasia',
          roleMap: { hr: { type: 'user', id: staff.id }, it: { type: 'user', id: builder.id } },
        },
      })
    ).json<RunDetail>()

    // Guest sees ONLY the assigned run in /runs and /my-work, gets 404 on unshared run
    expect((await call(`/api/alurkerja/runs/${runShared.id}`, { cookie: guest.cookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/runs/${runUnshared.id}`, { cookie: guest.cookie })).status).toBe(404)
    const guestWork = await (await call('/api/alurkerja/my-work', { cookie: guest.cookie })).json<MyWorkPayload>()
    expect(guestWork.taskRuns.map((t) => t.taskKey)).toEqual(['t2'])
    expect(guestWork.taskRuns[0]!.runId).toBe(runShared.id)

    // Guest cannot edit fields on task t1 (not assigned to them)
    const guestEditT1 = await call(`/api/alurkerja/runs/${runShared.id}/values`, {
      method: 'PATCH',
      cookie: guest.cookie,
      body: { values: { nama_lengkap: 'Hacker' } },
    })
    expect(guestEditT1.status).toBe(403)

    // Guest CAN edit fields on task t2 (assigned via group)
    const guestEditT2 = await call(`/api/alurkerja/runs/${runShared.id}/values`, {
      method: 'PATCH',
      cookie: guest.cookie,
      body: { values: { email_kantor: 'sari@nusakarya.id' } },
    })
    expect(guestEditT2.status).toBe(200)
  })

  it('validates schema keys, blocks empty publish, and pins active runs to immutable published versions (TC-03)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')

    // Reject duplicate field keys across tasks
    const dupSchema = sampleSchema()
    dupSchema.tasks[1]!.widgets.push({
      kind: 'field',
      type: 'short_text',
      key: 'nama_lengkap',
      label: 'Duplikat',
    })
    const dupRes = await call('/api/alurkerja/workflows', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Duplikat', emoji: '', description: '', scope: 'org', folderId: null, draft: dupSchema },
    })
    expect(dupRes.status).toBe(400)
    expect((await dupRes.json<{ error: string }>()).error).toBe('Kode isian harus berbeda untuk setiap isian, dan hanya memakai huruf kecil, angka, dan garis bawah.')

    // Create empty workflow -> publish fails
    const emptyWf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: adminCookie,
        body: { title: 'Kosong', emoji: '', description: '', scope: 'org', folderId: null },
      })
    ).json<WorkflowDetail>()

    const pubEmpty = await call(`/api/alurkerja/workflows/${emptyWf.id}/publish`, {
      method: 'POST',
      cookie: adminCookie,
    })
    expect(pubEmpty.status).toBe(400)
    expect((await pubEmpty.json<{ error: string }>()).error).toBe(
      'Tambahkan minimal satu tugas sebelum menerbitkan alur kerja.',
    )

    // Starting an unpublished workflow fails
    const startUnpub = await call('/api/alurkerja/runs', {
      method: 'POST',
      cookie: adminCookie,
      body: { workflowId: emptyWf.id, title: 'Gagal', roleMap: {} },
    })
    expect(startUnpub.status).toBe(400)
    expect((await startUnpub.json<{ error: string }>()).error).toBe(
      'Terbitkan alur kerja terlebih dahulu sebelum dijalankan.',
    )

    // Save v1 schema, publish, start run1
    const v1Schema = sampleSchema()
    await call(`/api/alurkerja/workflows/${emptyWf.id}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { title: 'SOP Rilis', emoji: '🚀', description: '', scope: 'org', folderId: null, draft: v1Schema },
    })
    const publishedV1 = await (
      await call(`/api/alurkerja/workflows/${emptyWf.id}/publish`, { method: 'POST', cookie: adminCookie })
    ).json<WorkflowDetail>()
    expect(publishedV1.publishedVersionNo).toBe(1)
    expect(publishedV1.hasDraftChanges).toBe(false)

    const run1 = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: adminCookie,
        body: { workflowId: emptyWf.id, title: 'Rilis v1', roleMap: {} },
      })
    ).json<RunDetail>()
    expect(run1.versionNo).toBe(1)
    expect(run1.schema.tasks).toHaveLength(3)

    // Mutate draft afterwards and publish v2 with only 1 task
    const v2Schema: WorkflowSchemaV1 = {
      schemaVersion: 1,
      roleSlots: [],
      tasks: [{ key: 'only', title: 'Tugas Baru v2', kind: 'task', isStop: false, widgets: [] }],
      rules: [],
    }
    const updatedDraft = await (
      await call(`/api/alurkerja/workflows/${emptyWf.id}`, {
        method: 'PUT',
        cookie: adminCookie,
        body: { title: 'SOP Rilis', emoji: '🚀', description: '', scope: 'org', folderId: null, draft: v2Schema },
      })
    ).json<WorkflowDetail>()
    expect(updatedDraft.hasDraftChanges).toBe(true)

    const publishedV2 = await (
      await call(`/api/alurkerja/workflows/${emptyWf.id}/publish`, { method: 'POST', cookie: adminCookie })
    ).json<WorkflowDetail>()
    expect(publishedV2.publishedVersionNo).toBe(2)

    // Active run1 stays pinned to immutable v1 (still has all 3 tasks!)
    const run1Reloaded = await (await call(`/api/alurkerja/runs/${run1.id}`, { cookie: adminCookie })).json<RunDetail>()
    expect(run1Reloaded.versionNo).toBe(1)
    expect(run1Reloaded.schema.tasks).toHaveLength(3)
    expect(run1Reloaded.taskRuns.map((t) => t.taskKey)).toEqual(['t1', 't2', 't3'])
  })

  it('enforces Stop Task, required fields, subtask persistence, run completion, and reopen (TC-04)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')

    const wf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: adminCookie,
        body: { title: 'Onboarding', emoji: '👋', description: '', scope: 'org', folderId: null, draft: sampleSchema() },
      })
    ).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: adminCookie })

    const run = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: adminCookie,
        body: { workflowId: wf.id, title: 'Onboarding Budi', roleMap: {} },
      })
    ).json<RunDetail>()

    // Trying to complete t2 before Stop Task t1 fails
    const blocked = await call(`/api/alurkerja/runs/${run.id}/tasks/t2/complete`, {
      method: 'POST',
      cookie: adminCookie,
    })
    expect(blocked.status).toBe(400)
    expect((await blocked.json<{ error: string }>()).error).toBe('Selesaikan tugas penghenti di atas terlebih dahulu.')

    // Trying to complete t1 without required fields fails
    const missingReq = await call(`/api/alurkerja/runs/${run.id}/tasks/t1/complete`, {
      method: 'POST',
      cookie: adminCookie,
    })
    expect(missingReq.status).toBe(400)
    expect((await missingReq.json<{ error: string }>()).error).toBe('Lengkapi semua isian wajib sebelum menyelesaikan tugas.')

    // Fill required fields for t1, complete t1
    await call(`/api/alurkerja/runs/${run.id}/values`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { values: { nama_lengkap: 'Budi', tanggal_masuk: '2026-12-25', tipe_kerja: 'Remote' } },
    })
    const doneT1 = await call(`/api/alurkerja/runs/${run.id}/tasks/t1/complete`, {
      method: 'POST',
      cookie: adminCookie,
    })
    expect(doneT1.status).toBe(200)

    // Save subtasks & email for t2, complete t2 & t3 -> run becomes completed
    const subRes = await call(`/api/alurkerja/runs/${run.id}/values`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        values: { email_kantor: 'budi@nusakarya.id' },
        subtasks: { taskKey: 't2', done: ['w_sub:os', 'w_sub:mail'] },
      },
    })
    expect(subRes.status).toBe(200)
    expect((await subRes.json<RunDetail>()).taskRuns[1]!.subtasksDone).toEqual(['w_sub:os', 'w_sub:mail'])

    expect((await call(`/api/alurkerja/runs/${run.id}/tasks/t2/complete`, { method: 'POST', cookie: adminCookie })).status).toBe(200)
    const doneAll = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t3/complete`, { method: 'POST', cookie: adminCookie })
    ).json<RunDetail>()
    expect(doneAll.status).toBe('completed')
    expect(doneAll.completedAt).not.toBeNull()

    // Reopen t3 -> run goes back to active & completedAt cleared
    const reopened = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t3/reopen`, { method: 'POST', cookie: adminCookie })
    ).json<RunDetail>()
    expect(reopened.status).toBe('active')
    expect(reopened.completedAt).toBeNull()
    expect(reopened.taskRuns[2]!.status).toBe('pending')
  })

  it('computes dynamic due dates in org timezone with weekend skip and supports My Work + standalone tasks (TC-05)', async () => {
    // Pure timezone & weekend-skip unit verification:
    // Friday 2026-12-18 10:00 WIB (Asia/Jakarta = UTC+7) + 1 business day = Monday 2026-12-21 10:00 WIB
    const friWib = zonedToUtcMs(2026, 12, 18, 10, 0, 0, 'Asia/Jakarta')
    const monWib = computeDueAt(friWib, { anchor: 'run_start', offsetValue: 1, offsetUnit: 'business_days' }, 'Asia/Jakarta')
    expect(isoDateInTimezone(monWib, 'Asia/Jakarta')).toBe('2026-12-21')

    // Bucket boundary respects Asia/Jakarta (01:00 WIB on Dec 20 is Dec 19 in UTC, still Dec 20 in WIB!)
    const earlySunWib = zonedToUtcMs(2026, 12, 20, 1, 0, 0, 'Asia/Jakarta')
    const sunEveningWib = zonedToUtcMs(2026, 12, 20, 17, 0, 0, 'Asia/Jakarta')
    expect(dueBucket(sunEveningWib, earlySunWib, 'Asia/Jakarta')).toBe('today')

    // End-to-end DB RPC verification with fixed clock (Friday 2026-12-18 10:00 WIB):
    const { cookie: adminCookie, user: admin } = await bootstrapAdmin('boss')
    const wf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: adminCookie,
        body: { title: 'Due Test', emoji: '⏱️', description: '', scope: 'org', folderId: null, draft: sampleSchema() },
      })
    ).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: adminCookie })

    const db = database(env)
    const started = await db.alurkerjaStartRun(
      admin.id,
      { workflowId: wf.id, title: 'Run Jumat', roleMap: {} },
      friWib,
    )
    expect(started.ok).toBe(true)
    if (!started.ok) return

    // t1: run_start + 1 business_day from Fri Dec 18 -> Mon Dec 21 (Asia/Jakarta)
    expect(isoDateInTimezone(started.data.taskRuns[0]!.dueAt!, 'Asia/Jakarta')).toBe('2026-12-21')
    // t2: anchored on task_completed (t1) -> null until t1 finishes
    expect(started.data.taskRuns[1]!.dueAt).toBeNull()
    // t3: anchored on date_field (tanggal_masuk) -> null until date entered
    expect(started.data.taskRuns[2]!.dueAt).toBeNull()

    // Enter tanggal_masuk = Friday 2026-12-25 -> t3 (+1 business day) becomes Monday 2026-12-28!
    const afterDate = await db.alurkerjaUpdateRunValues(
      admin.id,
      started.data.id,
      { values: { nama_lengkap: 'Sari', tanggal_masuk: '2026-12-25' } },
      friWib,
    )
    expect(afterDate.ok).toBe(true)
    if (!afterDate.ok) return
    expect(isoDateInTimezone(afterDate.data.taskRuns[2]!.dueAt!, 'Asia/Jakarta')).toBe('2026-12-28')

    // Complete t1 on Saturday 2026-12-19 09:00 WIB -> t2 (+2 business days) skips Sunday -> Tue 2026-12-22!
    const satWib = zonedToUtcMs(2026, 12, 19, 9, 0, 0, 'Asia/Jakarta')
    const afterComplete = await db.alurkerjaCompleteTask(admin.id, started.data.id, 't1', satWib)
    expect(afterComplete.ok).toBe(true)
    if (!afterComplete.ok) return
    expect(isoDateInTimezone(afterComplete.data.taskRuns[1]!.dueAt!, 'Asia/Jakarta')).toBe('2026-12-22')

    // Standalone personal tasks in My Work
    const taskRes = await call('/api/alurkerja/tasks', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Review kontrak vendor', dueDate: '2026-12-21' },
    })
    expect(taskRes.status).toBe(201)
    const st = await taskRes.json<StandaloneTask>()
    expect(isoDateInTimezone(st.dueAt!, 'Asia/Jakarta')).toBe('2026-12-21')

    const work = await (await call('/api/alurkerja/my-work', { cookie: adminCookie })).json<MyWorkPayload>()
    expect(work.standaloneTasks.some((t) => t.id === st.id)).toBe(true)
    expect(work.taskRuns.some((t) => t.runId === started.data.id && t.taskKey === 't2')).toBe(true)

    // Toggle & delete standalone task
    const toggle = await call(`/api/alurkerja/tasks/${st.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'completed' },
    })
    expect(toggle.status).toBe(200)
    expect((await toggle.json<StandaloneTask>()).status).toBe('completed')
    expect((await call(`/api/alurkerja/tasks/${st.id}`, { method: 'DELETE', cookie: adminCookie })).status).toBe(200)
  })

  it('sanitizes TipTap JSON strictly in pure TS (rejects raw HTML/script nodes)', () => {
    expect(parseRichDoc({ type: 'doc', content: [{ type: 'script', content: [] }] })).toBeNull()
    expect(
      parseRichDoc({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Klik', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }],
      }),
    ).toBeNull()
    const valid = parseRichDoc({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Aman', marks: [{ type: 'bold' }] }] }],
    })
    expect(valid?.type).toBe('doc')
  })
})
