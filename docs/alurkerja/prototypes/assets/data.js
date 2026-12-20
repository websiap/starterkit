// Prototype data, roles, and domain rules (../SPEC.md), kept in localStorage so actions on one page appear on the
// others. "Reset data" in the prototype bar restores the seed. Prototype only: real rules run in AlurkerjaDb.
(() => {
const KEY = 'alurkerja-proto-v1'
const TODAY = '2026-12-20'

window.PROTO = {
  app: { name: 'AlurKerja', tagline: 'SOP & Alur Kerja Tim', home: 'app-my-work.html' },
  roles: [
    { id: 'admin', label: 'Admin', user: { name: 'Budi Santoso', detail: 'Admin Organisasi' } },
    { id: 'builder', label: 'Builder', user: { name: 'Nadia Putri', detail: 'Builder SOP' } },
    { id: 'user', label: 'User', user: { name: 'Rina Wijaya', detail: 'Anggota Tim' } },
    { id: 'guest', label: 'Guest', user: { name: 'Andi Tamu', detail: 'Tamu Terbatas' } },
  ],
  nav: [
    { label: 'Utama', items: [
      { id: 'my-work', label: 'Tugas Saya', icon: 'check-square', href: 'app-my-work.html' },
      { id: 'library', label: 'Pustaka', icon: 'folder-kanban', href: 'app-library.html', roles: ['admin', 'builder', 'user'] },
      { id: 'run', label: 'Eksekusi', icon: 'play-circle', href: 'app-run.html' },
      { id: 'pages', label: 'Halaman SOP', icon: 'file-text', href: 'app-pages.html', roles: ['admin', 'builder', 'user'] },
      { id: 'datasets', label: 'Data Set', icon: 'table-2', href: 'app-datasets.html', roles: ['admin', 'builder', 'user'] },
      { id: 'reports', label: 'Laporan', icon: 'bar-chart-3', href: 'app-reports.html', roles: ['admin', 'builder', 'user'] },
    ] },
    { label: 'Pengelolaan', roles: ['admin'], items: [
      { id: 'admin', label: 'Peran & Audit', icon: 'shield-check', href: 'app-admin.html' },
      { id: 'mcp', label: 'Koneksi MCP', icon: 'sparkles', href: 'app-admin.html?tab=mcp' },
    ] },
  ],
}

function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function seed() {
  return {
    users: [
      { id: 'u1', name: 'Budi Santoso', email: 'budi@nusakarya.id', role: 'admin', group: 'Manajemen', active: true },
      { id: 'u2', name: 'Nadia Putri', email: 'nadia@nusakarya.id', role: 'builder', group: 'Operasional', active: true },
      { id: 'u3', name: 'Rina Wijaya', email: 'rina@nusakarya.id', role: 'user', group: 'HR & GA', active: true },
      { id: 'u4', name: 'Dimas Pratama', email: 'dimas@nusakarya.id', role: 'user', group: 'IT Support', active: true },
      { id: 'u5', name: 'Andi Tamu', email: 'andi@vendor-eksternal.id', role: 'guest', group: 'Eksternal', active: true },
    ],
    groups: [
      { id: 'g1', name: 'Manajemen', members: ['u1'] },
      { id: 'g2', name: 'Operasional', members: ['u2', 'u3'] },
      { id: 'g3', name: 'HR & GA', members: ['u3'] },
      { id: 'g4', name: 'IT Support', members: ['u4'] },
    ],
    folders: [
      { id: 'f1', name: 'Sumber Daya Manusia', scope: 'org', count: 2 },
      { id: 'f2', name: 'Operasional & Klien', scope: 'org', count: 2 },
      { id: 'f3', name: 'Draft Pribadi Nadia', scope: 'private', ownerId: 'u2', count: 1 },
    ],
    workflows: [
      {
        id: 'wf-onboard',
        folderId: 'f1',
        scope: 'org',
        emoji: '👋',
        title: 'Onboarding Karyawan Baru',
        description: 'Standar penerimaan karyawan mulai dari data kontrak, akun IT, sampai orientasi hari pertama.',
        status: 'published',
        version: 3,
        hasDraftChanges: true,
        updatedAt: '2026-12-19',
        tasks: [
          {
            key: 't1', position: 1, title: 'Verifikasi Data & Kontrak', kind: 'task', isStop: true, role: 'HR & GA', dueOffset: 0,
            widgets: [
              { kind: 'text', label: 'Instruksi', body: 'Pastikan KTP, NPWP, dan surat penawaran sudah ditandatangani sebelum akun IT dibuat.' },
              { kind: 'field', key: 'nama_lengkap', type: 'short_text', label: 'Nama lengkap karyawan', required: true },
              { kind: 'field', key: 'tipe_kerja', type: 'dropdown', label: 'Tipe kerja', required: true, options: ['WFO (Kantor)', 'Remote', 'Hybrid'] },
              { kind: 'field', key: 'divisi', type: 'dropdown', label: 'Divisi (dari Data Set)', required: true, dataSetId: 'ds-divisi' },
              { kind: 'field', key: 'tanggal_masuk', type: 'date', label: 'Tanggal mulai kerja', required: true },
            ],
          },
          {
            key: 't2', position: 2, title: 'Siapkan Laptop & Alamat Pengiriman', kind: 'task', isStop: false, role: 'IT Support', dueOffset: 1,
            widgets: [
              { kind: 'subtasks', label: 'Checklist persiapan perangkat', items: ['Install OS & enkripsi disk', 'Buat email perusahaan', 'Undang ke workspace tim'] },
              { kind: 'field', key: 'alamat_kirim', type: 'long_text', label: 'Alamat pengiriman perangkat (khusus Remote/Hybrid)', required: true },
              { kind: 'field', key: 'email_kantor', type: 'email', label: 'Email kantor yang dibuat', required: true },
            ],
          },
          {
            key: 't3', position: 3, title: 'Persetujuan Manajer HR & IT', kind: 'approval', isStop: true, role: 'Manajemen', approvalMode: 'sequential', dueOffset: 2,
            widgets: [
              { kind: 'snippet', label: 'Ringkasan persetujuan', template: 'Mohon setujui onboarding untuk {{nama_lengkap}} ({{tipe_kerja}} — {{divisi}}).' },
            ],
          },
          {
            key: 't4', position: 4, title: 'Orientasi Hari Pertama', kind: 'task', isStop: false, role: 'HR & GA', dueOffset: 3,
            widgets: [
              { kind: 'page', label: 'Panduan SOP terkait', pageId: 'pg-onboard' },
              { kind: 'text', label: 'Catatan', body: 'Kenalkan karyawan ke buddy tim dan jadwalkan check-in hari ke-30.' },
            ],
          },
        ],
        rules: [
          {
            id: 'r1',
            note: 'Sembunyikan alamat pengiriman perangkat jika karyawan WFO',
            ifField: 'tipe_kerja',
            op: 'is',
            value: 'WFO (Kantor)',
            effect: 'hide',
            targetType: 'field',
            targetKey: 'alamat_kirim',
          },
        ],
      },
      {
        id: 'wf-client',
        folderId: 'f2',
        scope: 'org',
        emoji: '🤝',
        title: 'Onboarding Klien Baru',
        description: 'Alur kickoff klien mulai dari konfirmasi scope, invoice DP, sampai akses ruang kerja.',
        status: 'published',
        version: 2,
        hasDraftChanges: false,
        updatedAt: '2026-12-18',
        tasks: [
          {
            key: 'c1', position: 1, title: 'Konfirmasi Scope & PIC Klien', kind: 'task', isStop: true, role: 'Operasional', dueOffset: 0,
            widgets: [
              { kind: 'field', key: 'nama_klien', type: 'short_text', label: 'Nama perusahaan klien', required: true },
              { kind: 'field', key: 'nilai_kontrak', type: 'numbers', label: 'Nilai kontrak (Rp)', required: true },
            ],
          },
          {
            key: 'c2', position: 2, title: 'Kickoff Meeting & Dokumen Awal', kind: 'task', isStop: false, role: 'Operasional', dueOffset: 2,
            widgets: [
              { kind: 'field', key: 'catatan_kickoff', type: 'long_text', label: 'Notulen kickoff', required: false },
            ],
          },
        ],
        rules: [],
      },
      {
        id: 'wf-audit',
        folderId: 'f2',
        scope: 'org',
        emoji: '🧾',
        title: 'Audit Internal Bulanan',
        description: 'Pemeriksaan kepatuhan dokumen operasional dan bukti transaksi setiap akhir bulan.',
        status: 'draft',
        version: 0,
        hasDraftChanges: true,
        updatedAt: TODAY,
        tasks: [
          {
            key: 'a1', position: 1, title: 'Kumpulkan Bukti Transaksi', kind: 'task', isStop: false, role: 'Operasional', dueOffset: 0,
            widgets: [{ kind: 'field', key: 'periode', type: 'short_text', label: 'Periode audit', required: true }],
          },
        ],
        rules: [],
      },
      {
        id: 'wf-private',
        folderId: 'f3',
        scope: 'private',
        ownerId: 'u2',
        emoji: '📝',
        title: 'Checklist Rilis Internal (Pribadi)',
        description: 'Draft pribadi Builder sebelum dipublikasikan ke pustaka organisasi.',
        status: 'draft',
        version: 0,
        hasDraftChanges: true,
        updatedAt: TODAY,
        tasks: [],
        rules: [],
      },
    ],
    runs: [
      {
        id: 'run-1',
        workflowId: 'wf-onboard',
        version: 3,
        title: 'Onboarding — Sari Rahmawati',
        status: 'active',
        startedBy: 'Nadia Putri',
        startedAt: addDays(TODAY, -1),
        dueAt: addDays(TODAY, 2),
        values: {
          nama_lengkap: 'Sari Rahmawati',
          tipe_kerja: 'Hybrid',
          divisi: 'Produk & Teknologi',
          tanggal_masuk: addDays(TODAY, 3),
          alamat_kirim: '',
          email_kantor: '',
        },
        taskRuns: [
          { key: 't1', status: 'pending', assignees: ['Rina Wijaya'], dueAt: TODAY, subtasksDone: [], approvedBy: null, approvalNote: '' },
          { key: 't2', status: 'pending', assignees: ['Dimas Pratama'], dueAt: addDays(TODAY, 1), subtasksDone: [0], approvedBy: null, approvalNote: '' },
          { key: 't3', status: 'pending', assignees: ['Budi Santoso'], dueAt: addDays(TODAY, 2), subtasksDone: [], approvedBy: null, approvalNote: '' },
          { key: 't4', status: 'pending', assignees: ['Rina Wijaya'], dueAt: addDays(TODAY, 3), subtasksDone: [], approvedBy: null, approvalNote: '' },
        ],
        approvals: [],
        comments: [
          { id: 'cm1', author: 'Nadia Putri', body: 'Kandidat mulai minggu depan, mohon prioritaskan akun email.', at: '2026-12-20 09:15' },
        ],
      },
      {
        id: 'run-2',
        workflowId: 'wf-onboard',
        version: 3,
        title: 'Onboarding — Hendra Kusuma',
        status: 'active',
        startedBy: 'Rina Wijaya',
        startedAt: addDays(TODAY, -3),
        dueAt: addDays(TODAY, -1),
        values: {
          nama_lengkap: 'Hendra Kusuma',
          tipe_kerja: 'WFO (Kantor)',
          divisi: 'Operasional',
          tanggal_masuk: addDays(TODAY, -2),
          alamat_kirim: '',
          email_kantor: 'hendra@nusakarya.id',
        },
        taskRuns: [
          { key: 't1', status: 'completed', assignees: ['Rina Wijaya'], dueAt: addDays(TODAY, -3), subtasksDone: [], approvedBy: null, approvalNote: '' },
          { key: 't2', status: 'completed', assignees: ['Dimas Pratama'], dueAt: addDays(TODAY, -2), subtasksDone: [0, 1, 2], approvedBy: null, approvalNote: '' },
          { key: 't3', status: 'pending', assignees: ['Budi Santoso'], dueAt: addDays(TODAY, -1), subtasksDone: [], approvedBy: null, approvalNote: '' },
          { key: 't4', status: 'pending', assignees: ['Rina Wijaya'], dueAt: TODAY, subtasksDone: [], approvedBy: null, approvalNote: '' },
        ],
        approvals: [],
        comments: [
          { id: 'cm2', author: 'Dimas Pratama', body: 'Laptop ThinkPad sudah diserahkan di meja Operasional.', at: '2026-12-19 16:40' },
        ],
      },
      {
        id: 'run-3',
        workflowId: 'wf-client',
        version: 2,
        title: 'Klien Baru — PT Maju Bersama',
        status: 'completed',
        startedBy: 'Nadia Putri',
        startedAt: addDays(TODAY, -5),
        dueAt: addDays(TODAY, -2),
        values: { nama_klien: 'PT Maju Bersama', nilai_kontrak: '45000000', catatan_kickoff: 'Target go-live Februari.' },
        taskRuns: [
          { key: 'c1', status: 'completed', assignees: ['Nadia Putri'], dueAt: addDays(TODAY, -5), subtasksDone: [], approvedBy: null, approvalNote: '' },
          { key: 'c2', status: 'completed', assignees: ['Nadia Putri'], dueAt: addDays(TODAY, -3), subtasksDone: [], approvedBy: null, approvalNote: '' },
        ],
        approvals: [],
        comments: [],
      },
    ],
    standaloneTasks: [
      { id: 'st1', title: 'Perbarui daftar kontak vendor IT', owner: 'Rina Wijaya', dueAt: TODAY, status: 'pending' },
      { id: 'st2', title: 'Review SOP keamanan password', owner: 'Budi Santoso', dueAt: addDays(TODAY, 2), status: 'pending' },
    ],
    pages: [
      {
        id: 'pg-onboard',
        folderId: 'f1',
        title: 'SOP Orientasi Hari Pertama',
        version: 4,
        status: 'published',
        reviewCycleDays: 90,
        nextReviewAt: addDays(TODAY, 45),
        updatedAt: '2026-12-15',
        body: `Tujuan\nMemastikan setiap karyawan baru memahami budaya kerja, akses sistem, dan target 30 hari pertama.\n\nLangkah Utama\n1. Sambutan pagi oleh HR dan pengenalan tim.\n2. Verifikasi akses email, SSO, dan repository.\n3. Pembahasan rencana kerja minggu pertama bersama atasan.\n4. Penjadwalan sesi check-in hari ke-30 dan ke-60.`,
        revisions: [
          { version: 4, by: 'Nadia Putri', at: '2026-12-15', note: 'Tambahkan langkah check-in hari ke-60' },
          { version: 3, by: 'Budi Santoso', at: '2026-10-02', note: 'Perbarui daftar akses workspace' },
        ],
      },
      {
        id: 'pg-security',
        folderId: 'f2',
        title: 'Kebijakan Akses & Data Klien',
        version: 2,
        status: 'published',
        reviewCycleDays: 180,
        nextReviewAt: addDays(TODAY, 120),
        updatedAt: '2026-12-10',
        body: `Aturan Umum\n- Semua data klien hanya disimpan di workspace resmi.\n- Tamu (Guest) hanya diberi akses ke tugas yang relevan.\n- Segera cabut akses anggota yang tidak lagi aktif.`,
        revisions: [
          { version: 2, by: 'Budi Santoso', at: '2026-12-10', note: 'Tegaskan aturan akses Guest' },
        ],
      },
    ],
    dataSets: [
      {
        id: 'ds-divisi',
        name: 'Daftar Divisi & Lead',
        description: 'Dipakai sebagai referensi dropdown pada alur kerja Onboarding & Persetujuan.',
        columns: ['Kode', 'Nama Divisi', 'Penanggung Jawab', 'Email'],
        rows: [
          ['PROD', 'Produk & Teknologi', 'Dimas Pratama', 'dimas@nusakarya.id'],
          ['OPS', 'Operasional', 'Nadia Putri', 'nadia@nusakarya.id'],
          ['HRGA', 'HR & GA', 'Rina Wijaya', 'rina@nusakarya.id'],
          ['MGMT', 'Manajemen', 'Budi Santoso', 'budi@nusakarya.id'],
        ],
      },
      {
        id: 'ds-vendor',
        name: 'Daftar Vendor Resmi',
        description: 'Data vendor perangkat IT dan logistik aktif.',
        columns: ['Kode', 'Nama Vendor', 'Kategori', 'Kontak'],
        rows: [
          ['V-01', 'PT Sarana Digital', 'Laptop & Perangkat', 'sales@saranadigital.id'],
          ['V-02', 'Nusantara Express', 'Kurir', 'cs@nusantaraex.id'],
        ],
      },
    ],
    savedViews: [
      { id: 'sv-active', name: 'Eksekusi Aktif', filter: 'active', scope: 'org' },
      { id: 'sv-overdue', name: 'Terlambat', filter: 'overdue', scope: 'org' },
      { id: 'sv-mine', name: 'Ditugaskan ke Saya', filter: 'mine', scope: 'org' },
      { id: 'sv-done', name: 'Selesai', filter: 'completed', scope: 'org' },
    ],
    activityLog: [
      { id: 'al1', actor: 'Budi Santoso', action: 'run.started', summary: 'Memulai eksekusi "Onboarding — Sari Rahmawati"', at: '2026-12-19 09:00' },
      { id: 'al2', actor: 'Dimas Pratama', action: 'task.completed', summary: 'Menyelesaikan "Siapkan Laptop" pada Onboarding — Hendra Kusuma', at: '2026-12-19 16:40' },
      { id: 'al3', actor: 'Nadia Putri', action: 'workflow.published', summary: 'Menerbitkan versi 3 untuk "Onboarding Karyawan Baru"', at: '2026-12-19 08:20' },
      { id: 'al4', actor: 'Budi Santoso', action: 'page.updated', summary: 'Memperbarui "Kebijakan Akses & Data Klien" (v2)', at: '2026-12-10 14:12' },
    ],
    mcpGrants: [
      { id: 'mcp1', client: 'Claude Desktop', user: 'Budi Santoso', scopes: 'mcp:read mcp:write', lastUsed: '2026-12-20 11:05', status: 'aktif' },
      { id: 'mcp2', client: 'Coding Agent (CLI)', user: 'Nadia Putri', scopes: 'mcp:read', lastUsed: '2026-12-19 17:20', status: 'aktif' },
    ],
    next: { run: 4, task: 3, folder: 4, row: 10 },
  }
}

const load = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY))
    if (v && v.workflows && v.runs) return v
  } catch {}
  return seed()
}
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))

function currentUser() {
  const r = window.PROTO.roles.find((x) => x.id === (ui.role ?? 'admin')) ?? window.PROTO.roles[0]
  return r.user
}

function logActivity(action, summary) {
  db.activityLog.unshift({
    id: 'al-' + Date.now(),
    actor: currentUser().name,
    action,
    summary,
    at: TODAY + ' ' + new Date().toTimeString().slice(0, 5),
  })
}

function evalRule(rule, values) {
  const val = String(values?.[rule.ifField] ?? '')
  if (rule.op === 'is') return val === rule.value
  if (rule.op === 'is_not') return val !== rule.value
  if (rule.op === 'contains') return val.toLowerCase().includes(String(rule.value || '').toLowerCase())
  return false
}

function hiddenTargets(wf, values) {
  const hiddenFields = new Set()
  const hiddenTasks = new Set()
  for (const r of (wf?.rules || [])) {
    const matched = evalRule(r, values)
    const shouldHide = r.effect === 'hide' ? matched : !matched
    if (shouldHide) {
      if (r.targetType === 'field') hiddenFields.add(r.targetKey)
      if (r.targetType === 'task') hiddenTasks.add(r.targetKey)
    }
  }
  return { hiddenFields, hiddenTasks }
}

function canSeeWorkflow(wf, roleId) {
  if (roleId === 'admin') return true
  if (wf.scope === 'private') return roleId === 'builder'
  return roleId !== 'guest'
}

window.S = {
  db,
  today: TODAY,
  save,
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? window.PROTO.roles[0].id },
  set role(r) { ui.role = r; saveUi() },
  currentUser,
  hiddenTargets,
  canSeeWorkflow,
  interpolate(tpl, values) {
    return String(tpl || '').replace(/\{\{(\w+)\}\}/g, (_, k) => values?.[k] || `[${k}]`)
  },
  addStandaloneTask(title, dueAt) {
    title = String(title || '').trim()
    if (!title) throw new Error('Judul tugas wajib diisi.')
    const item = { id: 'st-' + (db.next.task++), title, owner: currentUser().name, dueAt: dueAt || '', status: 'pending' }
    db.standaloneTasks.unshift(item)
    logActivity('task.created', `Menambah tugas pribadi "${title}"`)
    save()
    return item
  },
  toggleStandaloneTask(id) {
    const t = db.standaloneTasks.find((x) => x.id === id)
    if (!t) return
    t.status = t.status === 'completed' ? 'pending' : 'completed'
    save()
  },
  addFolder(name, scope) {
    if (!['admin', 'builder'].includes(S.role)) throw new Error('Hanya Admin atau Builder yang dapat membuat folder.')
    name = String(name || '').trim()
    if (!name) throw new Error('Nama folder wajib diisi.')
    const f = { id: 'f-' + (db.next.folder++), name, scope: scope === 'private' ? 'private' : 'org', count: 0 }
    db.folders.push(f)
    logActivity('folder.created', `Membuat folder "${name}"`)
    save()
    return f
  },
  startRun(workflowId, title) {
    if (S.role === 'guest') throw new Error('Tamu tidak dapat memulai eksekusi baru.')
    const wf = db.workflows.find((w) => w.id === workflowId)
    if (!wf) throw new Error('Alur kerja tidak ditemukan.')
    if (wf.status !== 'published') throw new Error('Terbitkan alur kerja terlebih dahulu sebelum dijalankan.')
    const run = {
      id: 'run-' + (db.next.run++),
      workflowId: wf.id,
      version: wf.version,
      title: String(title || '').trim() || `${wf.title} #${db.next.run}`,
      status: 'active',
      startedBy: currentUser().name,
      startedAt: TODAY,
      dueAt: addDays(TODAY, 3),
      values: {},
      taskRuns: wf.tasks.map((t) => ({
        key: t.key,
        status: 'pending',
        assignees: [currentUser().name],
        dueAt: addDays(TODAY, t.dueOffset || 0),
        subtasksDone: [],
        approvedBy: null,
        approvalNote: '',
      })),
      approvals: [],
      comments: [],
    }
    db.runs.unshift(run)
    logActivity('run.started', `Memulai eksekusi "${run.title}" (v${wf.version})`)
    save()
    return run
  },
  completeTask(runId, taskKey) {
    const run = db.runs.find((r) => r.id === runId)
    const wf = db.workflows.find((w) => w.id === run?.workflowId)
    if (!run || !wf) throw new Error('Eksekusi tidak ditemukan.')
    const idx = wf.tasks.findIndex((t) => t.key === taskKey)
    const taskDef = wf.tasks[idx]
    const taskRun = run.taskRuns.find((t) => t.key === taskKey)
    if (!taskDef || !taskRun) throw new Error('Tugas tidak ditemukan.')
    if (taskDef.kind === 'approval') throw new Error('Gunakan tombol Setujui atau Tolak untuk tugas persetujuan.')

    const { hiddenFields, hiddenTasks } = hiddenTargets(wf, run.values)
    // Stop Task enforcement (SPEC §4.4)
    for (let i = 0; i < idx; i++) {
      const prev = wf.tasks[i]
      if (hiddenTasks.has(prev.key)) continue
      const prevRun = run.taskRuns.find((t) => t.key === prev.key)
      if (prev.isStop && !['completed', 'approved'].includes(prevRun?.status)) {
        throw new Error('Selesaikan tugas penghenti di atas terlebih dahulu.')
      }
    }
    // Required fields validation (skip hidden fields)
    for (const w of taskDef.widgets) {
      if (w.kind === 'field' && w.required && !hiddenFields.has(w.key)) {
        if (!String(run.values[w.key] ?? '').trim()) {
          throw new Error('Isi semua field wajib sebelum menyelesaikan tugas.')
        }
      }
    }
    taskRun.status = 'completed'
    if (run.taskRuns.every((tr) => hiddenTasks.has(tr.key) || ['completed', 'approved'].includes(tr.status))) {
      run.status = 'completed'
    }
    logActivity('task.completed', `Menyelesaikan "${taskDef.title}" pada ${run.title}`)
    save()
  },
  decideApproval(runId, taskKey, decision, note) {
    if (!['admin', 'builder'].includes(S.role)) {
      throw new Error('Anda tidak memiliki akses untuk menyetujui tugas ini.')
    }
    const run = db.runs.find((r) => r.id === runId)
    const wf = db.workflows.find((w) => w.id === run?.workflowId)
    const idx = wf.tasks.findIndex((t) => t.key === taskKey)
    const taskDef = wf.tasks[idx]
    const taskRun = run.taskRuns.find((t) => t.key === taskKey)
    const { hiddenTasks } = hiddenTargets(wf, run.values)
    for (let i = 0; i < idx; i++) {
      const prev = wf.tasks[i]
      if (hiddenTasks.has(prev.key)) continue
      const prevRun = run.taskRuns.find((t) => t.key === prev.key)
      if (prev.isStop && !['completed', 'approved'].includes(prevRun?.status)) {
        throw new Error('Selesaikan tugas penghenti di atas terlebih dahulu.')
      }
    }
    if (decision === 'rejected' && !String(note || '').trim()) {
      throw new Error('Cantumkan alasan penolakan.')
    }
    taskRun.status = decision
    taskRun.approvedBy = currentUser().name
    taskRun.approvalNote = String(note || '').trim()
    run.approvals.unshift({ actor: currentUser().name, decision, note: taskRun.approvalNote, at: TODAY + ' ' + new Date().toTimeString().slice(0, 5) })
    if (run.taskRuns.every((tr) => hiddenTasks.has(tr.key) || ['completed', 'approved'].includes(tr.status))) {
      run.status = 'completed'
    } else if (decision === 'rejected') {
      run.status = 'active'
    }
    logActivity(`approval.${decision}`, `${decision === 'approved' ? 'Menyetujui' : 'Menolak'} "${taskDef.title}" pada ${run.title}`)
    save()
  },
  addComment(runId, body) {
    body = String(body || '').trim()
    if (!body) throw new Error('Komentar tidak boleh kosong.')
    const run = db.runs.find((r) => r.id === runId)
    if (!run) return
    run.comments.push({ id: 'cm-' + Date.now(), author: currentUser().name, body, at: TODAY + ' ' + new Date().toTimeString().slice(0, 5) })
    logActivity('comment.added', `Berkomentar pada "${run.title}"`)
    save()
  },
  publishWorkflow(wfId) {
    if (!['admin', 'builder'].includes(S.role)) throw new Error('Hanya Admin atau Builder yang dapat menerbitkan alur kerja.')
    const wf = db.workflows.find((w) => w.id === wfId)
    if (!wf) throw new Error('Alur kerja tidak ditemukan.')
    wf.status = 'published'
    wf.version += 1
    wf.hasDraftChanges = false
    wf.updatedAt = TODAY
    logActivity('workflow.published', `Menerbitkan versi ${wf.version} untuk "${wf.title}"`)
    save()
    return wf
  },
  addDataSetRow(dsId, values) {
    if (!['admin', 'builder', 'user'].includes(S.role)) throw new Error('Tidak punya akses mengubah Data Set.')
    const ds = db.dataSets.find((d) => d.id === dsId)
    if (!ds) throw new Error('Data Set tidak ditemukan.')
    if (!values[0]?.trim()) throw new Error('Kolom pertama wajib diisi.')
    ds.rows.push(values)
    logActivity('dataset.row_added', `Menambah baris ke "${ds.name}"`)
    save()
  },
  changeUserRole(userId, newRole) {
    if (S.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah peran.')
    const target = db.users.find((u) => u.id === userId)
    if (!target) return
    const activeAdmins = db.users.filter((u) => u.role === 'admin' && u.active)
    if (target.role === 'admin' && newRole !== 'admin' && activeAdmins.length <= 1) {
      throw new Error('Admin aktif terakhir tidak dapat diturunkan perannya.')
    }
    target.role = newRole
    logActivity('user.role_changed', `Mengubah peran ${target.name} menjadi ${newRole}`)
    save()
  },
}
})()
