// The built-in templates of "Alur kerja baru". Pure data: picking one makes an ordinary draft through the workflow API,
// so a template is checked like any draft and nothing links the workflow to it afterwards.

import type {
  ApprovalConfig, FormFieldType, FormFieldWidgetV1, PrincipalRef, WorkflowSchemaV1, WorkflowTaskV1, WorkflowWidgetV1,
} from './contract'
import type { LogicAction, LogicRuleV1 } from './logic'
import { richFromText } from './richtext'

export type WorkflowTemplate = {
  id: string
  emoji: string
  title: string
  description: string
  /** `approver` decides the approvals until someone changes them: an approval cannot be saved without one. */
  schema: (approver: PrincipalRef) => WorkflowSchemaV1
}

const text = (key: string, body: string): WorkflowWidgetV1 => ({ kind: 'content', type: 'text', key, label: 'Instruksi', doc: richFromText(body) })
const snippet = (key: string, template: string): WorkflowWidgetV1 => ({ kind: 'content', type: 'snippet', key, label: 'Ringkasan', template })
const checklist = (key: string, ...labels: string[]): WorkflowWidgetV1 =>
  ({ kind: 'content', type: 'subtasks', key, label: 'Daftar periksa', items: labels.map((label, i) => ({ key: `s${i + 1}`, label })) })
const field = (type: FormFieldType, key: string, label: string, extra: Partial<FormFieldWidgetV1> = {}): WorkflowWidgetV1 => ({ kind: 'field', type, key, label, ...extra })
const must = { required: true }

const task = (key: string, title: string, roleSlotKey: string, widgets: WorkflowWidgetV1[], extra: Partial<WorkflowTaskV1> = {}): WorkflowTaskV1 =>
  ({ key, title, kind: 'task', isStop: false, roleSlotKey, widgets, ...extra })
/** Nothing after an approval starts before it is given; a rejection opens `reopenTaskKey` again. */
const approval = (key: string, title: string, label: string, approver: PrincipalRef, reopenTaskKey: string, widgets: WorkflowWidgetV1[]): WorkflowTaskV1 => ({
  key, title, kind: 'approval', isStop: true, widgets,
  approval: { mode: 'single', steps: [{ label, approvers: [approver] }], reopenTaskKey } satisfies ApprovalConfig,
})

const afterStart = (offsetValue: number): Partial<WorkflowTaskV1> => ({ dueRule: { anchor: 'run_start', offsetValue, offsetUnit: 'business_days' } })
const afterDate = (anchorKey: string, offsetValue: number): Partial<WorkflowTaskV1> => ({ dueRule: { anchor: 'date_field', anchorKey, offsetValue, offsetUnit: 'business_days' } })
const afterTask = (anchorKey: string, offsetValue: number): Partial<WorkflowTaskV1> => ({ dueRule: { anchor: 'task_completed', anchorKey, offsetValue, offsetUnit: 'business_days' } })

const showWhen = (id: string, fieldKey: string, value: string, ...targets: [LogicAction['targetType'], string][]): LogicRuleV1 => ({
  id, match: 'all', conditions: [{ fieldKey, op: 'is', value }],
  actions: targets.map(([targetType, targetKey]) => ({ effect: 'show', targetType, targetKey })),
})

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'employee_onboarding',
    emoji: '👋',
    title: 'Onboarding Karyawan Baru',
    description: 'Dari data karyawan sampai evaluasi 30 hari: berkas, akun, perangkat, dan hari pertama.',
    schema: () => ({
      schemaVersion: 1,
      roleSlots: [{ key: 'hr', label: 'HR' }, { key: 'it', label: 'IT Support' }, { key: 'atasan', label: 'Atasan langsung' }],
      runDueRule: null,
      tasks: [
        task('t_data', 'Isi data karyawan', 'hr', [
          text('w_data', 'Lengkapi data ini lebih dulu. Tenggat tugas lain dihitung dari tanggal mulai kerja.'),
          field('short_text', 'nama_karyawan', 'Nama lengkap', must),
          field('email', 'email_pribadi', 'Email pribadi', must),
          field('short_text', 'jabatan', 'Jabatan', must),
          field('short_text', 'divisi', 'Divisi'),
          field('date', 'tanggal_mulai', 'Tanggal mulai kerja', must),
          field('dropdown', 'lokasi_kerja', 'Lokasi kerja', { ...must, options: ['Kantor', 'Jarak jauh'] }),
        ], { isStop: true, ...afterStart(1) }),
        task('t_berkas', 'Kumpulkan berkas kepegawaian', 'hr', [
          checklist('w_berkas', 'KTP', 'NPWP', 'Kartu Keluarga', 'Ijazah terakhir', 'Nomor rekening', 'BPJS Kesehatan dan Ketenagakerjaan'),
          field('file_upload', 'kontrak_kerja', 'Kontrak kerja yang sudah ditandatangani'),
        ], afterDate('tanggal_mulai', -3)),
        task('t_akun', 'Siapkan akun dan perangkat', 'it', [
          snippet('w_akun', 'Siapkan untuk {{nama_karyawan}} ({{jabatan}}, {{divisi}}), mulai {{tanggal_mulai}}.'),
          checklist('w_akses', 'Email kantor', 'Akses aplikasi kerja', 'Laptop dan perlengkapan', 'Perangkat dicatat sebagai inventaris'),
          field('email', 'email_kantor', 'Email kantor', must),
        ], afterDate('tanggal_mulai', -2)),
        task('t_meja', 'Siapkan meja dan kartu akses', 'hr', [
          checklist('w_meja', 'Meja dan kursi', 'Kartu akses gedung', 'Perlengkapan alat tulis'),
        ], afterDate('tanggal_mulai', -1)),
        task('t_kirim', 'Kirim perangkat ke alamat karyawan', 'it', [
          field('long_text', 'alamat_kirim', 'Alamat pengiriman', must),
          field('short_text', 'nomor_resi', 'Nomor resi'),
        ], afterDate('tanggal_mulai', -3)),
        task('t_hari_pertama', 'Sambut di hari pertama', 'atasan', [
          text('w_sambut', 'Luangkan waktu minimal satu jam untuk menjelaskan peran dan target karyawan.'),
          checklist('w_hari', 'Perkenalkan ke tim', 'Jelaskan budaya dan aturan kerja', 'Tunjuk rekan pendamping', 'Bahas target 30 hari'),
        ], afterDate('tanggal_mulai', 0)),
        task('t_evaluasi', 'Evaluasi 30 hari', 'atasan', [
          field('dropdown', 'hasil_evaluasi', 'Hasil evaluasi', { ...must, options: ['Sesuai harapan', 'Perlu pendampingan'] }),
          field('long_text', 'rencana_pendampingan', 'Rencana pendampingan', must),
          field('long_text', 'catatan_evaluasi', 'Catatan'),
        ], afterDate('tanggal_mulai', 22)),
      ],
      rules: [
        showWhen('r_kantor', 'lokasi_kerja', 'Kantor', ['task', 't_meja']),
        showWhen('r_jauh', 'lokasi_kerja', 'Jarak jauh', ['task', 't_kirim']),
        showWhen('r_dampingi', 'hasil_evaluasi', 'Perlu pendampingan', ['field', 'rencana_pendampingan']),
      ],
    }),
  },
  {
    id: 'client_onboarding',
    emoji: '🤝',
    title: 'Onboarding Klien Baru',
    description: 'Data klien, persetujuan kontrak, rapat kick-off, sampai serah terima ke tim pelaksana.',
    schema: (approver) => ({
      schemaVersion: 1,
      roleSlots: [{ key: 'sales', label: 'Sales' }, { key: 'manajer_akun', label: 'Manajer akun' }, { key: 'keuangan', label: 'Keuangan' }],
      runDueRule: null,
      tasks: [
        task('t_klien', 'Catat data klien', 'sales', [
          field('short_text', 'nama_klien', 'Nama perusahaan', must),
          field('short_text', 'nama_kontak', 'Nama kontak utama', must),
          field('email', 'email_kontak', 'Email kontak', must),
          field('short_text', 'telepon_kontak', 'Nomor telepon'),
          field('multi_choice', 'layanan', 'Layanan yang diambil', { ...must, options: ['Konsultasi', 'Implementasi', 'Pemeliharaan'] }),
          field('numbers', 'nilai_kontrak', 'Nilai kontrak (Rp)', must),
        ], { isStop: true, ...afterStart(1) }),
        task('t_kontrak', 'Siapkan kontrak', 'sales', [
          snippet('w_kontrak', 'Kontrak untuk {{nama_klien}}: {{layanan}}, nilai Rp {{nilai_kontrak}}.'),
          checklist('w_periksa', 'Ruang lingkup pekerjaan', 'Jadwal dan termin pembayaran', 'Pasal kerahasiaan', 'Pasal pengakhiran'),
          field('file_upload', 'draf_kontrak', 'Draf kontrak'),
        ], { isStop: true, ...afterTask('t_klien', 2) }),
        approval('t_setuju', 'Persetujuan kontrak', 'Pimpinan', approver, 't_kontrak', [
          snippet('w_setuju', '{{nama_klien}}, nilai kontrak Rp {{nilai_kontrak}}. Periksa draf pada tugas "Siapkan kontrak".'),
        ]),
        task('t_tagihan', 'Terbitkan tagihan pertama', 'keuangan', [
          field('short_text', 'nomor_tagihan', 'Nomor tagihan', must),
          field('date', 'jatuh_tempo_tagihan', 'Jatuh tempo pembayaran', must),
        ], afterTask('t_kontrak', 3)),
        task('t_kickoff', 'Rapat kick-off', 'manajer_akun', [
          checklist('w_kickoff', 'Undangan terkirim ke klien dan tim', 'Tujuan dan ukuran keberhasilan disepakati', 'Jalur komunikasi disepakati', 'Jadwal laporan disepakati'),
          field('date', 'tanggal_kickoff', 'Tanggal rapat', must),
          field('long_text', 'hasil_kickoff', 'Hasil rapat', must),
        ], afterTask('t_kontrak', 5)),
        task('t_serah', 'Serah terima ke tim pelaksana', 'manajer_akun', [
          checklist('w_serah', 'Akses dan dokumen klien dibagikan', 'Penanggung jawab harian ditunjuk', 'Klien diberi tahu kontak hariannya'),
        ], afterDate('tanggal_kickoff', 2)),
      ],
      rules: [],
    }),
  },
  {
    id: 'general_sop',
    emoji: '📘',
    title: 'SOP Umum',
    description: 'Kerangka untuk pekerjaan rutin apa pun: persiapan, pelaksanaan, pemeriksaan, dan tindak lanjut kendala.',
    schema: (approver) => ({
      schemaVersion: 1,
      roleSlots: [{ key: 'pelaksana', label: 'Pelaksana' }],
      runDueRule: null,
      tasks: [
        task('t_siap', 'Persiapan', 'pelaksana', [
          text('w_siap', 'Tulis di sini tujuan pekerjaan, alat yang dibutuhkan, dan syarat sebelum mulai.'),
          checklist('w_syarat', 'Alat dan bahan tersedia', 'Prosedur terbaru sudah dibaca'),
          field('date', 'tanggal_kerja', 'Tanggal pelaksanaan', must),
        ], { isStop: true, ...afterStart(1) }),
        task('t_kerja', 'Pelaksanaan', 'pelaksana', [
          text('w_kerja', 'Tulis langkah kerja satu per satu. Pecah menjadi beberapa tugas bila dikerjakan orang yang berbeda.'),
          checklist('w_langkah', 'Langkah 1', 'Langkah 2', 'Langkah 3'),
          field('dropdown', 'ada_kendala', 'Apakah ada kendala?', { ...must, options: ['Tidak', 'Ya'] }),
          field('long_text', 'uraian_kendala', 'Uraian kendala', must),
          field('file_upload', 'bukti_kerja', 'Bukti pekerjaan'),
        ], afterDate('tanggal_kerja', 0)),
        task('t_kendala', 'Tindak lanjuti kendala', 'pelaksana', [
          snippet('w_kendala', 'Kendala yang dilaporkan: {{uraian_kendala}}'),
          field('long_text', 'tindakan_perbaikan', 'Tindakan perbaikan', must),
        ], { isStop: true, ...afterTask('t_kerja', 2) }),
        approval('t_periksa', 'Pemeriksaan hasil', 'Pemeriksa', approver, 't_kerja', [
          snippet('w_periksa', 'Dikerjakan pada {{tanggal_kerja}}. Kendala: {{ada_kendala}}.'),
        ]),
      ],
      rules: [showWhen('r_kendala', 'ada_kendala', 'Ya', ['field', 'uraian_kendala'], ['task', 't_kendala'])],
    }),
  },
  {
    id: 'internal_audit',
    emoji: '🔍',
    title: 'Audit Internal',
    description: 'Rencana audit, pemeriksaan lapangan, daftar temuan, tindakan perbaikan, dan pengesahan laporan.',
    schema: (approver) => ({
      schemaVersion: 1,
      roleSlots: [{ key: 'auditor', label: 'Auditor' }, { key: 'auditi', label: 'Penanggung jawab area' }],
      runDueRule: null,
      tasks: [
        task('t_rencana', 'Susun rencana audit', 'auditor', [
          field('short_text', 'area_audit', 'Area yang diaudit', must),
          field('date', 'tanggal_audit', 'Tanggal audit', must),
          field('multi_choice', 'lingkup_audit', 'Lingkup', { ...must, options: ['Keuangan', 'Operasional', 'Keamanan data', 'Keselamatan kerja', 'Kepatuhan'] }),
          field('long_text', 'kriteria_audit', 'Kriteria atau standar acuan'),
        ], { isStop: true, ...afterStart(2) }),
        task('t_dokumen', 'Siapkan dokumen', 'auditi', [
          snippet('w_dokumen', 'Audit {{area_audit}} pada {{tanggal_audit}}. Lingkup: {{lingkup_audit}}.'),
          checklist('w_daftar', 'SOP yang berlaku', 'Catatan dan formulir terkait', 'Laporan audit sebelumnya'),
        ], afterDate('tanggal_audit', -1)),
        task('t_lapangan', 'Pemeriksaan lapangan', 'auditor', [
          checklist('w_lapangan', 'Wawancara dengan penanggung jawab', 'Pengamatan langsung', 'Pengambilan sampel catatan'),
          field('dropdown', 'ada_temuan', 'Apakah ada temuan?', { ...must, options: ['Tidak', 'Ya'] }),
          field('table', 'daftar_temuan', 'Daftar temuan', {
            ...must,
            columns: [{ key: 'temuan', label: 'Temuan', type: 'text' }, { key: 'tingkat', label: 'Tingkat (mayor/minor)', type: 'text' }, { key: 'rujukan', label: 'Rujukan', type: 'text' }],
          }),
          field('file_upload', 'bukti_audit', 'Bukti pemeriksaan'),
        ], { isStop: true, ...afterDate('tanggal_audit', 0) }),
        task('t_perbaikan', 'Tindakan perbaikan', 'auditi', [
          text('w_perbaikan', 'Jawab setiap temuan: penyebabnya, tindakan yang diambil, dan kapan selesai.'),
          field('long_text', 'akar_masalah', 'Akar masalah', must),
          field('long_text', 'rencana_perbaikan', 'Tindakan perbaikan', must),
          field('date', 'target_perbaikan', 'Target selesai', must),
        ], { isStop: true, ...afterTask('t_lapangan', 5) }),
        task('t_verifikasi', 'Verifikasi perbaikan', 'auditor', [
          field('dropdown', 'hasil_verifikasi', 'Hasil verifikasi', { ...must, options: ['Selesai', 'Selesai dengan catatan'] }),
          field('long_text', 'catatan_verifikasi', 'Catatan'),
        ], { isStop: true, ...afterDate('target_perbaikan', 1) }),
        task('t_laporan', 'Susun laporan audit', 'auditor', [
          field('long_text', 'ringkasan_audit', 'Ringkasan hasil', must),
          field('file_upload', 'laporan_audit', 'Laporan audit'),
        ], { isStop: true, ...afterTask('t_lapangan', 7) }),
        approval('t_sahkan', 'Pengesahan laporan', 'Pimpinan', approver, 't_laporan', [
          snippet('w_sahkan', 'Audit {{area_audit}}, {{tanggal_audit}}. Ringkasan: {{ringkasan_audit}}'),
        ]),
      ],
      rules: [showWhen('r_temuan', 'ada_temuan', 'Ya', ['field', 'daftar_temuan'], ['task', 't_perbaikan'], ['task', 't_verifikasi'])],
    }),
  },
]
