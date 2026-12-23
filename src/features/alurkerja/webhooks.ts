// Outgoing webhooks. A write adds one delivery per webhook that wants the event, in its own transaction; the alarm sends
// them outside the write lock (scheduler.ts calls `sendDeliveries`). Bodies name the run, the task, and the actor, never
// field values. Runs inside the Durable Object.

import { decryptSecret } from '@/features/settings/crypto'
import type { RpcContext } from '@/server/plugin'
import type { Webhook, WebhookDelivery, WebhookEvent, WebhookInput } from './contract-automation'
import { hmacHex, WEBHOOK_SECRET } from './crypto'
import { DELIVERY_KEEP, jobById, retryLater, setJob, type JobRow } from './jobs'
import { logActivity } from './activity'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>

const TIMEOUT = 10_000
/** Deliveries sent at the same time: a Worker keeps at most six connections waiting for an answer. */
const PARALLEL = 6

type Row = { id: number; name: string; url: string; events_json: string; active: number; created_at: number }
const NOT_FOUND = { ok: false as const, status: 404, error: 'Webhook tidak ditemukan.' }

const mapWebhook = (row: Row): Webhook => ({
  id: row.id, name: row.name, url: row.url, events: JSON.parse(row.events_json) as WebhookEvent[], active: row.active === 1, createdAt: row.created_at,
})

const nameOf = (sql: SqlStorage, userId: number) =>
  sql.exec<{ name: string }>("SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE id = ?", userId).toArray()[0]?.name ?? null

function addDelivery(sql: SqlStorage, webhookId: number, event: string, body: string, now: number): void {
  const { id } = sql.exec<{ id: number }>(
    'INSERT INTO ak_webhook_deliveries (webhook_id, event, body, created_at) VALUES (?, ?, ?, ?) RETURNING id',
    webhookId,
    event,
    body,
    now,
  ).one()
  setJob(sql, 'webhook', id, now, now)
}

/** Queues `event` for every active webhook that wants it. `actorId` null: a schedule, a public link, or a rule did it. */
export function emitEvent(sql: SqlStorage, event: WebhookEvent, about: { runId: number; taskKey?: string; actorId: number | null }, now: number): void {
  const targets = sql.exec<{ id: number; events_json: string }>('SELECT id, events_json FROM ak_webhooks WHERE active = 1').toArray()
    .filter((w) => (JSON.parse(w.events_json) as string[]).includes(event))
  if (!targets.length) return
  const run = sql.exec<{ title: string; status: string; workflow_id: number; workflow_title: string }>(
    `SELECT r.title, r.status, r.workflow_id, w.title AS workflow_title
     FROM ak_workflow_runs r JOIN ak_workflows w ON w.id = r.workflow_id WHERE r.id = ?`,
    about.runId,
  ).one()
  const task = about.taskKey === undefined ? null : sql.exec<{ title: string; status: string }>(
    'SELECT title, status FROM ak_task_runs WHERE run_id = ? AND task_key = ?',
    about.runId,
    about.taskKey,
  ).one()
  const body = JSON.stringify({
    event,
    createdAt: new Date(now).toISOString(),
    run: { id: about.runId, title: run.title, status: run.status, workflowId: run.workflow_id, workflowTitle: run.workflow_title },
    task: task && { key: about.taskKey, title: task.title },
    actor: about.actorId === null ? null : { id: about.actorId, name: nameOf(sql, about.actorId) },
  })
  for (const { id } of targets) addDelivery(sql, id, event, body, now)
}

// --- Admin ---

export const listWebhooks = (sql: SqlStorage): Webhook[] =>
  sql.exec<Row>('SELECT id, name, url, events_json, active, created_at FROM ak_webhooks ORDER BY id').toArray().map(mapWebhook)

/** Adds a webhook (with its encrypted secret) or changes one. The secret is made once and never changes. */
export function saveWebhook(sql: SqlStorage, actorId: number, input: WebhookInput, target: { id: number } | { secret: string }, now: number): Result<Webhook> {
  const row = 'id' in target
    ? sql.exec<Row>(
      'UPDATE ak_webhooks SET name = ?, url = ?, events_json = ?, active = ?, updated_at = ? WHERE id = ? RETURNING id, name, url, events_json, active, created_at',
      input.name, input.url, JSON.stringify(input.events), input.active ? 1 : 0, now, target.id,
    ).toArray()[0]
    : sql.exec<Row>(
      `INSERT INTO ak_webhooks (name, url, events_json, active, secret_enc, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, name, url, events_json, active, created_at`,
      input.name, input.url, JSON.stringify(input.events), input.active ? 1 : 0, target.secret, actorId, now, now,
    ).one()
  if (!row) return NOT_FOUND
  logActivity(sql, actorId, 'webhook.saved', 'org', null, `Menyimpan webhook "${row.name}"`, { webhookId: row.id }, now)
  return { ok: true, data: mapWebhook(row) }
}

export function deleteWebhook(sql: SqlStorage, actorId: number, id: number, now: number): Result<{ deleted: true }> {
  const row = sql.exec<{ name: string }>('DELETE FROM ak_webhooks WHERE id = ? RETURNING name', id).toArray()[0]
  if (!row) return NOT_FOUND
  logActivity(sql, actorId, 'webhook.deleted', 'org', null, `Menghapus webhook "${row.name}"`, { webhookId: id }, now)
  return { ok: true, data: { deleted: true } }
}

/** Queues a test delivery, also for a webhook that is turned off. */
export function pingWebhook(sql: SqlStorage, id: number, now: number): Result<{ queued: true }> {
  if (!sql.exec('SELECT 1 FROM ak_webhooks WHERE id = ?', id).toArray().length) return NOT_FOUND
  addDelivery(sql, id, 'ping', JSON.stringify({ event: 'ping', createdAt: new Date(now).toISOString() }), now)
  return { ok: true, data: { queued: true } }
}

export function listDeliveries(sql: SqlStorage, webhookId: number): WebhookDelivery[] {
  return sql.exec<{
    id: number; webhook_id: number; event: WebhookDelivery['event']; status: WebhookDelivery['status']; attempts: number
    response_status: number | null; last_error: string | null; created_at: number; run_at: number | null
  }>(
    `SELECT d.id, d.webhook_id, d.event, d.status, d.attempts, d.response_status, d.last_error, d.created_at, j.run_at
     FROM ak_webhook_deliveries d LEFT JOIN ak_jobs j ON j.kind = 'webhook' AND j.ref_id = d.id
     WHERE d.webhook_id = ? ORDER BY d.id DESC LIMIT 50`,
    webhookId,
  ).toArray().map((r) => ({
    id: r.id, webhookId: r.webhook_id, event: r.event, status: r.status, attempts: r.attempts,
    responseStatus: r.response_status, lastError: r.last_error, createdAt: r.created_at, nextAttemptAt: r.run_at,
  }))
}

// --- Delivery (the alarm) ---

type Due = { event: string; body: string; url: string; secret_enc: string; active: number }
type Outcome = { status: number | null; error: string | null }

async function post(env: Cloudflare.Env, id: number, due: Due, fetcher: Fetcher, now: number): Promise<Outcome> {
  try {
    const secret = await decryptSecret(env.SETTINGS_KEY, WEBHOOK_SECRET, due.secret_enc)
    const timestamp = String(Math.floor(now / 1000))
    const response = await fetcher(due.url, {
      method: 'POST',
      // A redirect could lead to an address `webhookUrl` refuses: it counts as a failure.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AlurKerja-Webhook',
        'X-AlurKerja-Event': due.event,
        'X-AlurKerja-Delivery': String(id),
        'X-AlurKerja-Timestamp': timestamp,
        'X-AlurKerja-Signature': `sha256=${await hmacHex(secret, `${timestamp}.${due.body}`)}`,
      },
      body: due.body,
    })
    await response.body?.cancel()
    return { status: response.status, error: response.ok ? null : `Server tujuan menjawab ${response.status}.` }
  } catch (error) {
    return { status: null, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) }
  }
}

/** Sends the due deliveries, a few at a time, and records each answer: sent, tried again later, or failed for good. */
export async function sendDeliveries(ctx: RpcContext, jobs: JobRow[], fetcher: Fetcher, clock: () => number): Promise<void> {
  for (let i = 0; i < jobs.length; i += PARALLEL) {
    await Promise.all(jobs.slice(i, i + PARALLEL).map(async (job) => {
      const due = ctx.sql.exec<Due>(
        `SELECT d.event, d.body, w.url, w.secret_enc, w.active
         FROM ak_webhook_deliveries d JOIN ak_webhooks w ON w.id = d.webhook_id WHERE d.id = ?`,
        job.ref_id,
      ).toArray()[0]
      const send = due && (due.active === 1 || due.event === 'ping')
      const outcome = send ? await post(ctx.env, job.ref_id, due, fetcher, clock()) : { status: null, error: 'Webhook dinonaktifkan.' }
      await ctx.write(() => ctx.storage.transactionSync(() => {
        // The webhook may have been deleted meanwhile: then there is no delivery left to update.
        if (!jobById(ctx.sql, job.id)) return
        const again = outcome.error !== null && send ? retryLater(ctx.sql, job, outcome.error, clock()) : false
        ctx.sql.exec(
          'UPDATE ak_webhook_deliveries SET status = ?, attempts = attempts + ?, response_status = ?, last_error = ? WHERE id = ?',
          outcome.error === null ? 'sent' : again ? 'pending' : 'failed',
          send ? 1 : 0,
          outcome.status,
          outcome.error,
          job.ref_id,
        )
        if (!again) ctx.sql.exec('DELETE FROM ak_jobs WHERE id = ?', job.id)
      }))
    }))
  }
}

export const pruneDeliveries = (sql: SqlStorage, now: number) =>
  sql.exec('DELETE FROM ak_webhook_deliveries WHERE created_at <= ?', now - DELIVERY_KEEP)
