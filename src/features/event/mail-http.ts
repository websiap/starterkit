// The template routes, once for all events (/api/admin/email) and once per event (/api/admin/acara/:id/email).
import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { OrderMailKind } from './contract'
import { bad, eventMissing, idParam, invalidId } from './http'
import { MAIL_KINDS, parseMailTemplate, type MailTemplate } from './mail-templates'

type Scope = 'global' | 'event'
type Target = { eventId: number | null; kind: OrderMailKind }

/** The event (null for all events) and the kind in the path, or the answer to a wrong one. */
function target(c: Context<Env>, scope: Scope): Target | Response {
  const eventId = scope === 'event' ? idParam(c) : null
  if (scope === 'event' && eventId === null) return invalidId(c)
  const kind = MAIL_KINDS.find((k) => k === c.req.param('kind'))
  return kind ? { eventId, kind } : c.json({ error: 'Template tidak ditemukan.' }, 404)
}

const withTemplate = (scope: Scope, run: (c: Context<Env>, at: Target, template: MailTemplate, body: Record<string, unknown>) => Promise<Response>): Handler<Env> => async (c) => {
  const at = target(c, scope)
  if (at instanceof Response) return at
  const body = await jsonInput(c)
  const template = parseMailTemplate(at.kind, body)
  return typeof template === 'string' ? bad(c, template) : run(c, at, template, body ?? {})
}

export const listTemplates = (scope: Scope): Handler<Env> => async (c) => {
  const eventId = scope === 'event' ? idParam(c) : null
  if (scope === 'event' && eventId === null) return invalidId(c)
  const list = await database(c.env).eventMailTemplates(eventId)
  return list ? c.json(list) : eventMissing(c)
}

export const saveTemplate = (scope: Scope) => withTemplate(scope, async (c, { eventId, kind }, template) =>
  await database(c.env).eventSaveMailTemplate(eventId, kind, template) ? c.json({ saved: true }) : eventMissing(c))

export const resetTemplate = (scope: Scope): Handler<Env> => async (c) => {
  const at = target(c, scope)
  if (at instanceof Response) return at
  return await database(c.env).eventResetMailTemplate(at.eventId, at.kind) ? c.json({ reset: true }) : eventMissing(c)
}

/** The template in the body (not saved), filled with a made-up order: `{ subject, html }`. */
export const previewTemplate = (scope: Scope) => withTemplate(scope, async (c, { eventId, kind }, template) => {
  const mail = await database(c.env).eventPreviewMail(eventId, kind, template, new URL(c.req.url).origin)
  return mail ? c.json({ subject: mail.subject, html: mail.html }) : eventMissing(c)
})

/** The same, sent to `to`. */
export const testTemplate = (scope: Scope) => withTemplate(scope, async (c, { eventId, kind }, template, body) => {
  const result = await database(c.env).eventSendTestMail(eventId, kind, template, body.to, new URL(c.req.url).origin)
  return result === null ? eventMissing(c) : result === true ? c.json({ queued: true }) : bad(c, result)
})
