// Why an account cannot be deleted. The rule itself is in the database: the foreign keys to `users` without a cascade,
// and the trigger `ak_users_keep_work` (plugin.ts) for the rest. This file only puts it in words for an admin.

/** Rows of the organization that name an account, as [table and condition, column, Indonesian name]. */
const WORK = [
  ['ak_workflows', 'owner_id', 'alur kerja'],
  ['ak_workflow_versions', 'published_by', 'versi alur kerja'],
  ['ak_folders', 'owner_id', 'folder'],
  ['ak_pages', 'owner_id', 'halaman SOP'],
  ['ak_page_revisions', 'created_by', 'versi halaman SOP'],
  ['ak_data_sets', 'created_by', 'data set'],
  ['ak_workflow_runs', 'started_by', 'eksekusi'],
  ['ak_task_runs', 'completed_by', 'tugas selesai'],
  ['ak_approvals', 'actor_id', 'keputusan persetujuan'],
  ['ak_comments', 'author_id', 'komentar'],
  ['ak_files', 'owner_id', 'file'],
  ["ak_saved_views WHERE scope = 'org'", 'owner_id', 'tampilan laporan bersama'],
  ['ak_schedules', 'owner_id', 'jadwal'],
  ['ak_share_links', 'created_by', 'formulir publik, tautan, atau pemicu'],
] as const

/** What to tell an admin who wants to delete this account, or null when nothing of the organization names it. */
export function accountKeptReason(sql: SqlStorage, userId: number): string | null {
  const counts = new Map<string, number>()
  for (const [table, column] of WORK) {
    const { n } = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}${table.includes(' WHERE ') ? ' AND' : ' WHERE'} ${column} = ?`, userId).one()
    if (n) counts.set(table, n)
  }
  if (!counts.size) return null
  const list = WORK.filter(([table]) => counts.has(table)).map(([table, , label]) => `${counts.get(table)} ${label}`).join(', ')
  // Both work in the name of their maker, so they stop with the account (schedules.ts, links.ts).
  const stops = counts.has('ak_schedules') || counts.has('ak_share_links')
    ? ' Jadwal, formulir publik, tautan, dan pemicu buatannya ikut berhenti sampai dibuat atau disimpan ulang oleh akun lain.'
    : ''
  return `Akun ini tidak bisa dihapus karena pekerjaan organisasi masih mencatat namanya: ${list}. Pilih Nonaktifkan saja: orangnya tidak bisa masuk lagi, dan semua pekerjaannya tetap ada.${stops}`
}
