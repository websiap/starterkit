import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import { parseListQuery } from '@/server/list'
import type { Env } from '@/server/types'
import { buildCsv } from '@/features/alurkerja/csv'
import { REPORT_LIST_SPEC } from '@/features/alurkerja/reports'
import { readReportExtra } from './index'

function formatIso(ms: number | null): string {
  return ms === null ? '' : new Date(ms).toISOString()
}

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const params = new URL(c.req.url).searchParams
  const state = parseListQuery(params, REPORT_LIST_SPEC)
  const extra = readReportExtra(params)
  const result = await database(c.env).alurkerjaExportReportRuns(user.id, state, extra)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)

  const { items, fieldKeys } = result.data
  const headers = [
    'ID',
    'Eksekusi',
    'Alur Kerja',
    'Versi',
    'Status',
    'Progres',
    'Tenggat',
    'Dimulai Oleh',
    'Dibuat',
    ...fieldKeys,
  ]
  const rows = items.map((r) => [
    r.id,
    r.title,
    r.workflowTitle,
    `v${r.versionNo}`,
    r.status === 'completed' ? 'Selesai' : r.status === 'archived' ? 'Diarsipkan' : 'Berjalan',
    `${r.completedTasks}/${r.totalTasks}`,
    formatIso(r.dueAt),
    r.startedByName,
    formatIso(r.createdAt),
    ...fieldKeys.map((k) => r.fields[k] ?? ''),
  ])

  const csv = buildCsv(headers, rows)
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="laporan-alurkerja.csv"',
      'Cache-Control': 'no-store',
    },
  })
}
