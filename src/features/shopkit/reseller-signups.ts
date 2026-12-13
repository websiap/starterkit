// Pendaftaran Reseller (Durable Object only): the form's settings, a customer's application, and staff decisions.
import { getSetting, putSetting } from '@/features/settings/server'
import type { FieldErrors } from './contract'
import { customerIdOf } from './customer-auth'
import { queueCustomerMail } from './notifications'
import {
  DEFAULT_SIGNUP_FORM, type Application, type ApplicationDecision, type ApplicationInput, type ApplicationStatus, type SignupForm, type SignupPage,
} from './reseller-signup'

type Failure = { status: 404 | 409; error: string }

/** The page's settings. Whether it is open is the public setting `shopkit.resellerSignup` (the footer reads it). */
export function signupForm(sql: SqlStorage): SignupForm {
  const row = sql.exec<{ data: string }>('SELECT data FROM shopkit_reseller_form WHERE id = 1').toArray()[0]
  const { enabled: _, ...stored } = row ? JSON.parse(row.data) as SignupForm : DEFAULT_SIGNUP_FORM
  return { ...DEFAULT_SIGNUP_FORM, ...stored, enabled: getSetting(sql, 'shopkit.resellerSignup') as boolean }
}

export function saveSignupForm(sql: SqlStorage, form: SignupForm): SignupForm | FieldErrors {
  if (form.defaultGroupId !== null && !sql.exec('SELECT 1 FROM shopkit_reseller_groups WHERE id = ?', form.defaultGroupId).toArray().length) {
    return { errors: { defaultGroupId: 'Grup tidak ditemukan.' } }
  }
  const { enabled, ...stored } = form
  sql.exec('INSERT INTO shopkit_reseller_form (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', JSON.stringify(stored))
  putSetting(sql, 'shopkit.resellerSignup', enabled, null)
  return signupForm(sql)
}

type CustomerRow = { id: number; first_name: string; last_name: string; email: string; phone: string; group: string | null }
const customerOf = (sql: SqlStorage, id: number) => sql.exec<CustomerRow>(`SELECT c.id, c.first_name, c.last_name, c.email, c.phone, g.name AS "group"
  FROM shopkit_customers c LEFT JOIN shopkit_reseller_groups g ON g.id = c.reseller_group_id WHERE c.id = ?`, id).toArray()[0]
const latestOf = (sql: SqlStorage, customerId: number) => sql.exec<{ status: ApplicationStatus; reason: string; created_at: number }>(
  'SELECT status, reason, created_at FROM shopkit_reseller_applications WHERE customer_id = ? ORDER BY id DESC LIMIT 1', customerId).toArray()[0]

/** `/daftar-reseller` for a visitor; null when the page is off. */
export function signupPage(sql: SqlStorage, hash: string | null): SignupPage | null {
  const form = signupForm(sql)
  if (!form.enabled) return null
  const id = customerIdOf(sql, hash)
  const customer = id === null ? undefined : customerOf(sql, id)
  const latest = customer ? latestOf(sql, customer.id) : undefined
  return {
    form: { title: form.title, intro: form.intro, questions: form.questions },
    account: customer ? { name: `${customer.first_name} ${customer.last_name}`.trim(), email: customer.email, phone: customer.phone } : null,
    group: customer?.group ?? null,
    application: latest ? { status: latest.status, reason: latest.reason, createdAt: latest.created_at } : null,
  }
}

/** A signed-in customer applies. 404 when the page is off; 409 when already a reseller or waiting. */
export function applyForReseller(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, hash: string | null, input: ApplicationInput, origin: string):
  { ok: true } | FieldErrors | Failure | { status: 401; error: string } {
  const { sql } = storage
  return storage.transactionSync(() => {
    const form = signupForm(sql)
    if (!form.enabled) return { status: 404 as const, error: 'Pendaftaran reseller sedang ditutup.' }
    const id = customerIdOf(sql, hash)
    if (id === null) return { status: 401 as const, error: 'Masuk ke akunmu dulu.' }
    const customer = customerOf(sql, id)!
    if (customer.group) return { status: 409 as const, error: 'Kamu sudah terdaftar sebagai reseller.' }
    if (latestOf(sql, id)?.status === 'pending') return { status: 409 as const, error: 'Pendaftaranmu sedang diperiksa.' }
    const region = sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ? AND level = 3', input.district).toArray()[0]
    if (!region) return { errors: { district: 'Pilih kecamatan dari daftar.' } }
    const answers = form.questions.filter((q) => input.answers[q.id]).map((q) => ({ label: q.label, value: input.answers[q.id]! }))
    sql.exec(`INSERT INTO shopkit_reseller_applications (customer_id, status, phone, district, region_label, answers, created_at)
      VALUES (?, 'pending', ?, ?, ?, ?, ?)`, id, input.phone, input.district, region.label, JSON.stringify(answers), Date.now())
    if (!customer.phone) sql.exec('UPDATE shopkit_customers SET phone = ? WHERE id = ?', input.phone, id)
    queueCustomerMail(sql, 'staff_reseller_application', id, origin, { application_link: `${origin}/admin/reseller/applications` })
    return { ok: true as const }
  })
}

type ApplicationRow = {
  id: number; status: ApplicationStatus; code: string | null; first_name: string | null; last_name: string | null; email: string | null
  phone: string; district: string; region_label: string; answers: string; group_id: number | null; group_name: string | null; reason: string
  created_at: number; decided_at: number | null; decided_by: string | null
}
const APPLICATIONS = `SELECT a.id, a.status, c.code, c.first_name, c.last_name, c.email, a.phone, a.district, a.region_label, a.answers, a.group_id,
  g.name AS group_name, a.reason, a.created_at, a.decided_at,
  (SELECT CASE WHEN display_name <> '' THEN display_name ELSE username END FROM users WHERE id = a.decided_by) AS decided_by
  FROM shopkit_reseller_applications a LEFT JOIN shopkit_customers c ON c.id = a.customer_id LEFT JOIN shopkit_reseller_groups g ON g.id = a.group_id`
const view = (r: ApplicationRow): Application => ({
  id: r.id, status: r.status, customer: r.code ? { code: r.code, name: `${r.first_name} ${r.last_name}`.trim(), email: r.email ?? '' } : null,
  phone: r.phone, district: r.district, regionLabel: r.region_label, answers: JSON.parse(r.answers) as Application['answers'],
  groupId: r.group_id, groupName: r.group_name, reason: r.reason, createdAt: r.created_at, decidedAt: r.decided_at, decidedBy: r.decided_by,
})

/** Applications of one status, newest first (waiting ones oldest first: the queue). Counts per status for the tabs. */
export function listApplications(sql: SqlStorage, status: ApplicationStatus): { items: Application[]; counts: Record<ApplicationStatus, number> } {
  const items = sql.exec<ApplicationRow>(`${APPLICATIONS} WHERE a.status = ? ORDER BY a.created_at ${status === 'pending' ? 'ASC' : 'DESC'}, a.id LIMIT 500`, status).toArray().map(view)
  const counts = { pending: 0, approved: 0, rejected: 0 }
  for (const r of sql.exec<{ status: ApplicationStatus; n: number }>('SELECT status, count(*) AS n FROM shopkit_reseller_applications GROUP BY status').toArray()) counts[r.status] = r.n
  return { items, counts }
}

/** Setujui (into a group) or Tolak a waiting application, and tell the buyer. Null for an unknown id. */
export function decideApplication(sql: SqlStorage, actorId: number, id: number, decision: ApplicationDecision, origin: string): Application | FieldErrors | Failure | null {
  const row = sql.exec<{ customer_id: number | null; status: ApplicationStatus }>('SELECT customer_id, status FROM shopkit_reseller_applications WHERE id = ?', id).toArray()[0]
  if (!row) return null
  if (row.status !== 'pending') return { status: 409, error: 'Pendaftaran ini sudah diputuskan.' }
  if (row.customer_id === null) return { status: 409, error: 'Pelanggan ini sudah dihapus.' }
  const now = Date.now()
  if (decision.action === 'approve') {
    const group = sql.exec<{ name: string }>('SELECT name FROM shopkit_reseller_groups WHERE id = ?', decision.groupId).toArray()[0]
    if (!group) return { errors: { groupId: 'Grup tidak ditemukan.' } }
    sql.exec(`UPDATE shopkit_reseller_applications SET status = 'approved', group_id = ?, decided_by = ?, decided_at = ? WHERE id = ?`, decision.groupId, actorId, now, id)
    sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE id = ?', decision.groupId, row.customer_id)
    queueCustomerMail(sql, 'customer_reseller_approved', row.customer_id, origin, { reseller_group: group.name })
  } else {
    sql.exec(`UPDATE shopkit_reseller_applications SET status = 'rejected', reason = ?, decided_by = ?, decided_at = ? WHERE id = ?`, decision.reason, actorId, now, id)
    queueCustomerMail(sql, 'customer_reseller_rejected', row.customer_id, origin, { reject_reason: decision.reason || '-', signup_link: `${origin}/daftar-reseller` })
  }
  return view(sql.exec<ApplicationRow>(`${APPLICATIONS} WHERE a.id = ?`, id).one())
}
