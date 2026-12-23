// The `send_email` widget: fills in a mail from the run's values and adds it to the outbox of the `mail` plugin, sent
// by hand or when the task is completed. A value the sender may not see is never filled in. Runs inside the Durable Object.

import { isAddress } from '@/features/mail/contract'
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { restrictedParts } from './access'
import { logActivity } from './activity'
import type { EmailState, OrgMembership, RunValues, SendEmailWidgetV1, WorkflowSchemaV1, WorkflowTaskV1 } from './contract'
import { interpolateSnippet } from './logic'

const MAX_RECIPIENTS = 10

export type MailRun = { runId: number; runTitle: string; schema: WorkflowSchemaV1; values: RunValues }

const refOf = (runId: number, widgetKey: string) => `alurkerja:${runId}:${widgetKey}`

/** Someone without an account (a public form): sees nothing of a restricted task. */
const STRANGER: OrgMembership = { userId: 0, orgRole: 'guest', groupIds: [] }

export const emailWidgets = (task: WorkflowTaskV1): SendEmailWidgetV1[] =>
  task.widgets.filter((w): w is SendEmailWidgetV1 => w.kind === 'content' && w.type === 'send_email')

/** Adds the widget's mail to the outbox, one per recipient. Returns why it could not, or null. */
export function queueEmail(sql: SqlStorage, sender: OrgMembership | null, run: MailRun, widget: SendEmailWidgetV1, now: number): string | null {
  if (!mailEnabled(sql)) return 'Pengiriman email belum diaktifkan di Pengaturan.'
  const secret = restrictedParts(sender ?? STRANGER, run.schema).fields
  const values = Object.fromEntries(Object.entries(run.values).filter(([key]) => !secret.has(key)))
  const fill = (template: string) => interpolateSnippet(template, values)

  const to = [...new Set(fill(widget.to).split(/[\s,;]+/).filter(Boolean))]
  if (!to.length) return 'Penerima email masih kosong.'
  if (to.length > MAX_RECIPIENTS) return `Penerima email maksimal ${MAX_RECIPIENTS} alamat.`
  const wrong = to.find((address): boolean => !isAddress(address))
  if (wrong) return `Alamat email penerima tidak valid: ${wrong.slice(0, 80)}`

  const subject = fill(widget.subject).replace(/\s+/g, ' ').trim().slice(0, 300)
  const text = fill(widget.body).slice(0, 200_000)
  if (!subject || !text) return 'Subjek dan isi email wajib diisi.'
  for (const address of to) enqueueMail(sql, { to: address, subject, text, ref: refOf(run.runId, widget.key) }, now)
  return null
}

/** Sends the automatic mails of a task that was just completed. A mail that cannot be sent is logged and blocks nothing. */
export function sendOnComplete(sql: SqlStorage, sender: OrgMembership | null, run: MailRun, task: WorkflowTaskV1, now: number): void {
  for (const widget of emailWidgets(task)) {
    if (widget.trigger !== 'on_complete') continue
    const error = queueEmail(sql, sender, run, widget, now)
    logActivity(
      sql,
      sender?.userId ?? null,
      error ? 'email.failed' : 'email.queued',
      'run',
      run.runId,
      error
        ? `Email otomatis tugas "${task.title}" pada "${run.runTitle}" tidak terkirim: ${error}`
        : `Mengirim email otomatis tugas "${task.title}" pada "${run.runTitle}"`,
      { runId: run.runId, taskKey: task.key },
      now,
    )
  }
}

/** The last send of each email widget in `schema`. Says how many recipients, not who: an address may come from a field the reader may not see. */
export function emailStates(sql: SqlStorage, runId: number, schema: WorkflowSchemaV1): Record<string, EmailState> {
  const out: Record<string, EmailState> = {}
  for (const widget of schema.tasks.flatMap(emailWidgets)) {
    const rows = sql.exec<{ status: string; last_error: string | null; created_at: number }>(
      'SELECT status, last_error, created_at FROM mail_outbox WHERE ref = ? ORDER BY id DESC LIMIT ?',
      refOf(runId, widget.key),
      MAX_RECIPIENTS,
    ).toArray()
    const last = rows.filter((r) => r.created_at === rows[0]!.created_at)
    if (!last.length) continue
    const failed = last.find((r) => r.status === 'failed')
    out[widget.key] = {
      recipients: last.length,
      status: failed ? 'failed' : last.every((r) => r.status === 'sent') ? 'sent' : 'pending',
      error: (failed ?? last.find((r) => r.last_error))?.last_error ?? null,
      at: last[0]!.created_at,
    }
  }
  return out
}
