import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type {
  Folder,
  OrgGroup,
  OrgMembership,
  PageDetail,
  PageRevision,
  RunDetail,
  WorkflowDetail,
  WorkflowSchemaV1,
} from './contract'
import { diffWorkflowSchemas } from './diff'
import { evaluateLogic, interpolateSnippet } from './logic'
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

describe('AlurKerja Phase 2 — Conditional Logic AST, Diff, Approvals, Permissions & SOP Pages (TC-06..TC-08)', () => {
  it('evaluates AND/OR Conditional Logic AST, skips hidden required fields & hidden Stop Tasks, and updates run visibility (TC-06)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')

    const schema: WorkflowSchemaV1 = {
      schemaVersion: 1,
      roleSlots: [],
      tasks: [
        {
          key: 't1',
          title: 'Data Karyawan',
          kind: 'task',
          isStop: false,
          widgets: [
            { kind: 'field', type: 'dropdown', key: 'tipe_kerja', label: 'Tipe kerja', options: ['WFO', 'Remote', 'Hybrid'], required: true },
            { kind: 'field', type: 'numbers', key: 'budget', label: 'Budget' },
            { kind: 'field', type: 'long_text', key: 'alamat_kirim', label: 'Alamat kirim', required: true },
            {
              kind: 'field',
              type: 'table',
              key: 'perangkat',
              label: 'Daftar perangkat',
              columns: [
                { key: 'nama', label: 'Nama', type: 'text' },
                { key: 'qty', label: 'Jumlah', type: 'number' },
              ],
            },
            { kind: 'content', type: 'snippet', key: 'w_snip', template: 'Ringkasan: {{tipe_kerja}} ({{perangkat}})' },
          ],
        },
        {
          key: 't_audit',
          title: 'Audit Budget Besar (Stop)',
          kind: 'task',
          isStop: true,
          widgets: [],
        },
        {
          key: 't_final',
          title: 'Serah Terima',
          kind: 'task',
          isStop: false,
          widgets: [],
        },
      ],
      rules: [
        {
          id: 'r_hide_addr',
          note: 'WFO tidak perlu alamat pengiriman',
          match: 'all',
          conditions: [{ fieldKey: 'tipe_kerja', op: 'is', value: 'WFO' }],
          actions: [{ effect: 'hide', targetType: 'field', targetKey: 'alamat_kirim' }],
        },
        {
          id: 'r_show_audit',
          note: 'Tampilkan Audit Stop Task hanya jika Remote/Hybrid DAN budget > 10000000',
          match: 'all',
          conditions: [
            { fieldKey: 'tipe_kerja', op: 'in', value: ['Remote', 'Hybrid'] },
            { fieldKey: 'budget', op: 'gt', value: 10_000_000 },
          ],
          actions: [{ effect: 'show', targetType: 'task', targetKey: 't_audit' }],
        },
      ],
    }

    // Pure AST & snippet unit check
    const evalWfo = evaluateLogic(schema, { tipe_kerja: 'WFO', budget: 5_000_000 })
    expect(evalWfo.hiddenFields.has('alamat_kirim')).toBe(true)
    expect(evalWfo.hiddenTasks.has('t_audit')).toBe(true)

    const evalHighRemote = evaluateLogic(schema, { tipe_kerja: 'Remote', budget: 20_000_000 })
    expect(evalHighRemote.hiddenFields.has('alamat_kirim')).toBe(false)
    expect(evalHighRemote.hiddenTasks.has('t_audit')).toBe(false)

    expect(interpolateSnippet('Ringkasan: {{tipe_kerja}} ({{perangkat}})', {
      tipe_kerja: 'WFO',
      perangkat: [{ nama: 'Laptop', qty: 1 }, { nama: 'Mouse', qty: 2 }],
    })).toBe('Ringkasan: WFO (2 baris)')

    // End-to-end API test
    const wf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: adminCookie,
        body: { title: 'Alur AST', emoji: '🔀', description: '', scope: 'org', folderId: null, draft: schema },
      })
    ).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: adminCookie })

    const run = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: adminCookie,
        body: { workflowId: wf.id, title: 'Run WFO', roleMap: {} },
      })
    ).json<RunDetail>()

    // Initially t_audit is hidden (controlled by show rule); totalTasks = 2
    expect(run.taskRuns.find((t) => t.taskKey === 't_audit')?.isHidden).toBe(true)
    expect(run.totalTasks).toBe(2)

    // Set WFO + table rows (alamat_kirim stays empty, but is hidden by AST!)
    const updated = await (
      await call(`/api/alurkerja/runs/${run.id}/values`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: {
          values: {
            tipe_kerja: 'WFO',
            budget: 5_000_000,
            perangkat: [{ nama: 'Monitor', qty: 1 }],
          },
        },
      })
    ).json<RunDetail>()
    expect(updated.hiddenFields).toContain('alamat_kirim')

    // Completing t1 succeeds even though required field alamat_kirim is empty (it is hidden!)
    const doneT1 = await call(`/api/alurkerja/runs/${run.id}/tasks/t1/complete`, {
      method: 'POST',
      cookie: adminCookie,
    })
    expect(doneT1.status).toBe(200)

    // Completing t_final succeeds even though Stop Task t_audit is incomplete (it is hidden!)
    const doneFinal = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_final/complete`, {
        method: 'POST',
        cookie: adminCookie,
      })
    ).json<RunDetail>()
    expect(doneFinal.status).toBe('completed')

    // Now reveal t_audit by setting tipe_kerja=Remote & budget=15000000 -> run reverts to active!
    const revealed = await (
      await call(`/api/alurkerja/runs/${run.id}/values`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { values: { tipe_kerja: 'Remote', budget: 15_000_000 } },
      })
    ).json<RunDetail>()
    expect(revealed.taskRuns.find((t) => t.taskKey === 't_audit')?.isHidden).toBe(false)
    expect(revealed.status).toBe('active')
  })

  it('enforces sequential & parallel approvals, audit trail, rejection reopen, and task permissions (TC-07)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const builder = await createMemberWithRole(adminCookie, 'nadia', 'builder')
    const approver1 = await createMemberWithRole(adminCookie, 'mgr_hr', 'user')
    const approver2 = await createMemberWithRole(adminCookie, 'mgr_it', 'user')
    const bystander = await createMemberWithRole(adminCookie, 'staff_lain', 'user')

    const itGroup = await (
      await call('/api/admin/alurkerja/groups', {
        method: 'POST',
        cookie: adminCookie,
        body: { name: 'Lead IT', description: '', memberIds: [approver2.id] },
      })
    ).json<OrgGroup>()

    const schema: WorkflowSchemaV1 = {
      schemaVersion: 1,
      roleSlots: [],
      tasks: [
        {
          key: 't_prep',
          title: 'Siapkan Berkas',
          kind: 'task',
          isStop: true,
          defaultAssignees: [{ type: 'user', id: builder.id }],
          permissions: { mode: 'assignees_only' },
          widgets: [],
        },
        {
          key: 't_seq',
          title: 'Persetujuan Berjenjang',
          kind: 'approval',
          isStop: true,
          approval: {
            mode: 'sequential',
            reopenTaskKey: 't_prep',
            steps: [
              { label: 'Tahap 1: Manajer HR', approvers: [{ type: 'user', id: approver1.id }] },
              { label: 'Tahap 2: Lead IT', approvers: [{ type: 'group', id: itGroup.id }] },
            ],
          },
          widgets: [],
        },
        {
          key: 't_par',
          title: 'Persetujuan Paralel',
          kind: 'approval',
          isStop: false,
          approval: {
            mode: 'parallel',
            steps: [
              { label: 'HR Sign-off', approvers: [{ type: 'user', id: approver1.id }] },
              { label: 'IT Sign-off', approvers: [{ type: 'group', id: itGroup.id }] },
            ],
          },
          widgets: [],
        },
        {
          key: 't_secret',
          title: 'Tugas Khusus Terbatas',
          kind: 'task',
          isStop: false,
          defaultAssignees: [{ type: 'user', id: builder.id }],
          permissions: { mode: 'restricted', allow: [{ type: 'user', id: builder.id }] },
          widgets: [],
        },
      ],
      rules: [],
    }

    const wf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: builder.cookie,
        body: { title: 'Alur Persetujuan', emoji: '✅', description: '', scope: 'org', folderId: null, draft: schema },
      })
    ).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: builder.cookie })

    const run = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: builder.cookie,
        body: { workflowId: wf.id, title: 'Pengajuan Laptop', roleMap: {} },
      })
    ).json<RunDetail>()

    // Task permissions: approver1 (not assigned to t_prep) cannot complete assignees_only t_prep (403)
    expect(
      (await call(`/api/alurkerja/runs/${run.id}/tasks/t_prep/complete`, { method: 'POST', cookie: approver1.cookie })).status,
    ).toBe(403)
    // Restricted task t_secret is hidden from approver1's view of the run
    const approverRunView = await (await call(`/api/alurkerja/runs/${run.id}`, { cookie: approver1.cookie })).json<RunDetail>()
    expect(approverRunView.taskRuns.some((t) => t.taskKey === 't_secret')).toBe(false)

    // Builder completes t_prep
    expect((await call(`/api/alurkerja/runs/${run.id}/tasks/t_prep/complete`, { method: 'POST', cookie: builder.cookie })).status).toBe(200)

    // Cannot complete approval via normal /complete endpoint
    expect((await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/complete`, { method: 'POST', cookie: approver1.cookie })).status).toBe(400)

    // Sequential: step 2 approver (approver2) CANNOT approve before step 1 (approver1)
    const earlyStep2 = await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
      method: 'POST',
      cookie: approver2.cookie,
      body: { decision: 'approved', note: 'Lompat' },
    })
    expect(earlyStep2.status).toBe(403)
    expect((await earlyStep2.json<{ error: string }>()).error).toBe('Anda tidak memiliki akses untuk menyetujui tugas ini.')

    // Unauthorized bystander receives 404 (not in run)
    expect(
      (await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
        method: 'POST',
        cookie: bystander.cookie,
        body: { decision: 'approved', note: '' },
      })).status,
    ).toBe(404)

    // Reject without reason fails with exact Indonesian message
    const badReject = await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
      method: 'POST',
      cookie: approver1.cookie,
      body: { decision: 'rejected', note: '' },
    })
    expect(badReject.status).toBe(400)
    expect((await badReject.json<{ error: string }>()).error).toBe('Cantumkan alasan penolakan.')

    // Step 1 rejects with reason -> t_seq = rejected, t_prep automatically reopened, append-only log recorded!
    const rejected = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
        method: 'POST',
        cookie: approver1.cookie,
        body: { decision: 'rejected', note: 'Lampirkan penawaran vendor.' },
      })
    ).json<RunDetail>()
    expect(rejected.taskRuns.find((t) => t.taskKey === 't_seq')?.status).toBe('rejected')
    expect(rejected.taskRuns.find((t) => t.taskKey === 't_prep')?.status).toBe('pending')
    expect(rejected.approvals).toHaveLength(1)
    expect(rejected.approvals[0]!.decision).toBe('rejected')

    // Downstream parallel approval blocked by rejected Stop Task t_seq
    expect(
      (await call(`/api/alurkerja/runs/${run.id}/tasks/t_par/approve`, {
        method: 'POST',
        cookie: approver1.cookie,
        body: { decision: 'approved', note: '' },
      })).status,
    ).toBe(400)

    // Builder completes reopened t_prep -> t_seq resets to pending (keeping audit row in ak_approvals!)
    const resubmitted = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_prep/complete`, { method: 'POST', cookie: builder.cookie })
    ).json<RunDetail>()
    expect(resubmitted.taskRuns.find((t) => t.taskKey === 't_seq')?.status).toBe('pending')
    expect(resubmitted.approvals).toHaveLength(1)

    // Sequential round 2: approver1 approves step 1 -> still pending; approver2 (via group) approves step 2 -> approved!
    const step1Ok = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
        method: 'POST',
        cookie: approver1.cookie,
        body: { decision: 'approved', note: 'OK HR' },
      })
    ).json<RunDetail>()
    expect(step1Ok.taskRuns.find((t) => t.taskKey === 't_seq')?.status).toBe('pending')
    expect(step1Ok.taskRuns.find((t) => t.taskKey === 't_seq')?.approvalState?.currentStepIndex).toBe(1)

    const step2Ok = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_seq/approve`, {
        method: 'POST',
        cookie: approver2.cookie,
        body: { decision: 'approved', note: 'OK IT' },
      })
    ).json<RunDetail>()
    expect(step2Ok.taskRuns.find((t) => t.taskKey === 't_seq')?.status).toBe('approved')
    expect(step2Ok.approvals).toHaveLength(3) // 1 reject + 2 approvals (append-only)

    // Parallel approval: approver2 can approve BEFORE approver1; becomes 'approved' once both approve!
    const par1 = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_par/approve`, {
        method: 'POST',
        cookie: approver2.cookie,
        body: { decision: 'approved', note: 'IT oke' },
      })
    ).json<RunDetail>()
    expect(par1.taskRuns.find((t) => t.taskKey === 't_par')?.status).toBe('pending')

    const par2 = await (
      await call(`/api/alurkerja/runs/${run.id}/tasks/t_par/approve`, {
        method: 'POST',
        cookie: approver1.cookie,
        body: { decision: 'approved', note: 'HR oke' },
      })
    ).json<RunDetail>()
    expect(par2.taskRuns.find((t) => t.taskKey === 't_par')?.status).toBe('approved')
  })

  it('validates TipTap JSON SOP Pages, revisions, restore, page widget linking, folder guard, and diff (TC-08)', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('boss')
    const builder = await createMemberWithRole(adminCookie, 'nadia', 'builder')
    const staff = await createMemberWithRole(adminCookie, 'rina', 'user')
    const guest = await createMemberWithRole(adminCookie, 'andi', 'guest')

    // Reject disallowed TipTap JSON (script node / javascript: link)
    const badPage = await call('/api/alurkerja/pages', {
      method: 'POST',
      cookie: builder.cookie,
      body: {
        title: 'XSS Test',
        scope: 'org',
        folderId: null,
        content: { type: 'doc', content: [{ type: 'rawHtml', content: [] }] },
        reviewCycleDays: 90,
        note: '',
      },
    })
    expect(badPage.status).toBe(400)
    expect((await badPage.json<{ error: string }>()).error).toBe('Format dokumen SOP tidak valid.')

    // Create org folder and SOP page inside it
    const folder = await (
      await call('/api/alurkerja/folders', {
        method: 'POST',
        cookie: builder.cookie,
        body: { name: 'Kebijakan', scope: 'org', parentId: null },
      })
    ).json<Folder>()

    const pageV1 = await (
      await call('/api/alurkerja/pages', {
        method: 'POST',
        cookie: builder.cookie,
        body: {
          title: 'SOP Orientasi',
          scope: 'org',
          folderId: folder.id,
          content: richFromText('Langkah 1: Pengenalan tim.'),
          reviewCycleDays: 90,
          note: 'Draft awal',
        },
      })
    ).json<PageDetail>()
    expect(pageV1.currentVersionNo).toBe(1)
    expect(pageV1.nextReviewAt).not.toBeNull()

    // Deleting folder containing an SOP page must fail
    const delFolder = await call(`/api/alurkerja/folders/${folder.id}`, {
      method: 'DELETE',
      cookie: builder.cookie,
    })
    expect(delFolder.status).toBe(400)
    expect((await delFolder.json<{ error: string }>()).error).toBe(
      'Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu.',
    )

    // Draft org page is 404 to regular user and guest
    expect((await call(`/api/alurkerja/pages/${pageV1.id}`, { cookie: staff.cookie })).status).toBe(404)
    expect((await call(`/api/alurkerja/pages/${pageV1.id}`, { cookie: guest.cookie })).status).toBe(404)

    // Update page -> creates v2 revision; publish -> visible to user, still 404 to guest
    const pageV2 = await (
      await call(`/api/alurkerja/pages/${pageV1.id}`, {
        method: 'PUT',
        cookie: builder.cookie,
        body: {
          title: 'SOP Orientasi Hari Pertama',
          scope: 'org',
          folderId: folder.id,
          content: richFromText('Langkah 1: Pengenalan tim.\n\nLangkah 2: Akses sistem.'),
          reviewCycleDays: 90,
          note: 'Tambah langkah akses sistem',
        },
      })
    ).json<PageDetail>()
    expect(pageV2.currentVersionNo).toBe(2)

    expect((await call(`/api/alurkerja/pages/${pageV1.id}/publish`, { method: 'POST', cookie: builder.cookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/pages/${pageV1.id}`, { cookie: staff.cookie })).status).toBe(200)
    expect((await call(`/api/alurkerja/pages/${pageV1.id}`, { cookie: guest.cookie })).status).toBe(404)

    // List revisions & restore v1 -> creates v3 with v1 content
    const revs = await (await call(`/api/alurkerja/pages/${pageV1.id}/revisions`, { cookie: builder.cookie })).json<PageRevision[]>()
    expect(revs.map((r) => r.versionNo)).toEqual([2, 1])

    const restored = await (
      await call(`/api/alurkerja/pages/${pageV1.id}/restore`, {
        method: 'POST',
        cookie: builder.cookie,
        body: { versionNo: 1 },
      })
    ).json<PageDetail>()
    expect(restored.currentVersionNo).toBe(3)
    expect(restored.title).toBe('SOP Orientasi')

    // Link SOP page inside a workflow via `page` widget and verify diff + linkedPages in run
    const v1Schema: WorkflowSchemaV1 = {
      schemaVersion: 1,
      roleSlots: [],
      tasks: [
        {
          key: 't1',
          title: 'Baca SOP',
          kind: 'task',
          isStop: false,
          widgets: [{ kind: 'content', type: 'page', key: 'w_page', label: 'Panduan', pageId: pageV1.id }],
        },
      ],
      rules: [],
    }
    const wf = await (
      await call('/api/alurkerja/workflows', {
        method: 'POST',
        cookie: builder.cookie,
        body: { title: 'Alur SOP', emoji: '📄', description: '', scope: 'org', folderId: null, draft: v1Schema },
      })
    ).json<WorkflowDetail>()
    await call(`/api/alurkerja/workflows/${wf.id}/publish`, { method: 'POST', cookie: builder.cookie })

    const run = await (
      await call('/api/alurkerja/runs', {
        method: 'POST',
        cookie: staff.cookie,
        body: { workflowId: wf.id, title: 'Eksekusi SOP', roleMap: {} },
      })
    ).json<RunDetail>()
    expect(run.linkedPages[String(pageV1.id)]?.title).toBe('SOP Orientasi')

    // Diff check between published v1 and modified draft
    const v2Schema: WorkflowSchemaV1 = {
      ...v1Schema,
      tasks: [
        { ...v1Schema.tasks[0]!, title: 'Baca SOP Wajib', isStop: true },
        { key: 't2', title: 'Konfirmasi', kind: 'task', isStop: false, widgets: [] },
      ],
    }
    const diff = diffWorkflowSchemas(v1Schema, v2Schema)
    expect(diff.hasChanges).toBe(true)
    expect(diff.summary.added).toBe(1)
    expect(diff.summary.modified).toBe(1)
  })
})
