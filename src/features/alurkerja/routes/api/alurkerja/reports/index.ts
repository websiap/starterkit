import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import { parseListQuery } from '@/server/list'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { REPORT_LIST_SPEC, type ReportExtra } from '@/features/alurkerja/reports'

const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,47}$/

export function readReportExtra(params: URLSearchParams): ReportExtra {
  const workflowId = parsePositiveId(params.get('workflowId') ?? undefined)
  const assigned = params.get('assigned') === 'me' ? 'me' : ''
  const overdue = params.get('overdue') === '1'
  const rawFields = params.get('fields') ?? ''
  const fields = rawFields
    ? [...new Set(rawFields.split(',').map((k) => k.trim()).filter((k) => FIELD_KEY_RE.test(k)))].slice(0, 10)
    : []
  return {
    ...(workflowId ? { workflowId } : {}),
    ...(assigned ? { assigned } : {}),
    ...(overdue ? { overdue: true } : {}),
    ...(fields.length ? { fields } : {}),
  }
}

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const params = new URL(c.req.url).searchParams
  const state = parseListQuery(params, REPORT_LIST_SPEC)
  const extra = readReportExtra(params)
  const result = await database(c.env).alurkerjaListReportRuns(user.id, state, extra)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
