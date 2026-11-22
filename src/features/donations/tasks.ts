// CS tasks (docs/donations/DESIGN.md §5, INVENTORY 7): the manual compose channel. A task holds one rendered
// message for one recipient; CS opens the wa.me link with that text in their own WhatsApp. Opening the link
// records nothing — marking the task sent or skipped does, and eligibility is rechecked when the task is shown
// and again when it is marked. A gift paid meanwhile drops its open waiting tasks. No code path here sends
// anything: the only outgoing call a task ever makes is the browser opening `wa.me`.
//
// Links inside a message are stored relative (`/invoice/INV#token`, `/kuitansi/INV`): the Durable Object has no
// request origin, and the compose dialog makes them absolute with `location.origin` when it builds the wa.me
// link and shows the text. Runs inside the Durable Object.
import type { DomainError, TaskDetail, TaskKind, TaskMarkInput, TaskView, TemplateInput, TemplateView } from './contract'
import { taskMarkInput } from './contract'
import { actorOf } from './accounts'
import { hashToken, CAPABILITY_TTL } from './capability'
import { displayAmount, fromSqlMoney } from './money'
import { recipientState } from './contacts'
import { organizationNumber } from './codes'

export type { TaskDetail, TaskKind, TaskMarkInput, TaskView, TemplateInput, TemplateView }

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

/** The allowlisted template tokens (INVENTORY 7.12): donor, payment, campaign, CS, referral, items, receipt.
 *  Anything else in a template is left untouched and never substituted — no arbitrary template execution. */
export const TOKENS = [
  'sapaan', 'nama', 'nomor', 'email',
  'invoice', 'jumlah', 'kode_unik', 'bank', 'batas_waktu',
  'kampanye', 'tautan_kampanye',
  'cs', 'penggalang', 'rincian',
  'tautan_invoice', 'tautan_kuitansi',
] as const

/** The reason a task was skipped, as the compose dialog offers them. Free text beyond the list is kept too. */
export const SKIP_REASONS = [
  'Nomor tidak aktif / salah',
  'Donatur minta tidak dihubungi (opt-out)',
  'Sudah dihubungi lewat kanal lain',
  'Lainnya',
] as const

const clean = (value: string): string => value.replace(/\r/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

/** Substitutes the allowlisted tokens with the context's values; unknown `{tokens}` are removed, never filled
 *  from user data. Plain WhatsApp: no HTML escaping, control characters stripped. */
export function renderTemplate(body: string, context: Partial<Record<(typeof TOKENS)[number], string>>): string {
  return clean(body).replace(/\{([a-z_]+)\}/g, (whole, name: string) => {
    const value = (context as Record<string, string | undefined>)[name]
    return name in context && typeof value === 'string' ? clean(value) : ''
  }).slice(0, 3000)
}

/** The contact behind a donation's WhatsApp number: found by the normalized digits, or created from the
 *  donation's own data (source `donation`). Null when the number is blocked — nothing may be composed to it. */
export function contactOfDonation(sql: SqlStorage, donation: {
  whatsapp: string; name: string; salutation: string; user_id: number | null
}, now: number): { id: number; blocked: boolean } | null {
  const existing = sql.exec<{ id: number; blocked_at: number | null }>(
    'SELECT id, blocked_at FROM donations_contacts WHERE whatsapp = ?', donation.whatsapp).toArray()[0]
  if (existing) return { id: existing.id, blocked: existing.blocked_at !== null }
  if (!/^628\d{7,11}$/.test(donation.whatsapp)) return null
  const id = sql.exec<{ id: number }>(
    `INSERT INTO donations_contacts (whatsapp, name, salutation, source, user_id, created_at, updated_at)
     VALUES (?, ?, ?, 'donation', ?, ?, ?) RETURNING id`,
    donation.whatsapp, donation.name, donation.salutation, donation.user_id, now, now).one().id
  return { id, blocked: false }
}

const donationContext = (sql: SqlStorage, donationId: number) => {
  const row = sql.exec<{
    invoice: string; campaign_title: string; currency: 'IDR' | 'MYR'; payable: string; unique_code: number | null
    bank_label: string; bank_number: string; bank_holder: string; expires_at: number | null; name: string
    salutation: string; whatsapp: string; email: string; status: string
  }>(
    `SELECT d.invoice, c.title AS campaign_title, d.currency, d.payable, d.unique_code,
            d.bank_label, d.bank_number, d.bank_holder, a.expires_at, d.name, d.salutation, d.whatsapp, d.email, d.status
     FROM donations_donations AS d
     JOIN donations_campaigns AS c ON c.id = d.campaign_id
     LEFT JOIN donations_unique_allocations AS a ON a.donation_id = d.id AND a.released_at IS NULL
     WHERE d.id = ?`, donationId).toArray()[0]
  if (!row) return null
  const when = row.expires_at
    ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(row.expires_at)
    : ''
  return {
    row,
    context: {
      invoice: row.invoice,
      jumlah: displayAmount(fromSqlMoney(row.payable)!, row.currency),
      kode_unik: row.unique_code !== null ? ` , tepat sampai 3 digit terakhir ${row.unique_code}` : '',
      bank: `${row.bank_label} ${row.bank_number} a.n. ${row.bank_holder}`,
      batas_waktu: when,
      kampanye: row.campaign_title,
      tautan_kampanye: '',
      tautan_invoice: `/invoice/${row.invoice}`,
      tautan_kuitansi: `/kuitansi/${row.invoice}`,
      rincian: '',
      penggalang: '',
    } as Partial<Record<(typeof TOKENS)[number], string>>,
  }
}

/** Renders a template for one donation, filling the donor and CS tokens from the database. `override` replaces
 *  individual context values first (a fresh capability link, say). */
export function renderForDonation(sql: SqlStorage, body: string, donationId: number, csName: string,
  override: Partial<Record<(typeof TOKENS)[number], string>> = {}): string | null {
  const found = donationContext(sql, donationId)
  if (!found) return null
  return renderTemplate(body, { ...found.context, ...override, sapaan: found.row.salutation, nama: found.row.name, nomor: found.row.whatsapp, email: found.row.email, cs: csName })
}

/** The staff name a task is attributed to: the assigned CS when there is one, otherwise the organization. */
export const csNameFor = (sql: SqlStorage, donationId: number): string => {
  const row = sql.exec<{ name: string | null }>(
    `SELECT coalesce(party.name, nullif(staff.display_name, ''), staff.username) AS name
     FROM donations_donations AS d
     LEFT JOIN users AS staff ON staff.id = d.assigned_cs
     LEFT JOIN donations_parties AS party ON party.user_id = staff.id
     WHERE d.id = ?`, donationId).toArray()[0]
  return row?.name ?? organizationNumber(sql) ?? 'Tim donasi'
}

export type NewTask = {
  kind: TaskKind
  donationId: number | null
  contactId: number
  stage?: number | null
  templateId?: number | null
  templateName?: string
  message: string
  assignee?: number | null
  appearAt?: number
  occurrenceId?: number | null
  scheduleId?: number | null
}

/** Inserts one task. Dedupe is by the partial unique indexes: one `new_donation` and one `success` task per
 *  donation, one follow-up stage per donation, one recipient per schedule occurrence. A task for a blocked
 *  number is refused at the door; an opted-out contact still gets their own donation's tasks. */
export function insertTask(sql: SqlStorage, task: NewTask, now: number): { created: boolean } {
  const blocked = sql.exec<{ blocked_at: number | null }>('SELECT blocked_at FROM donations_contacts WHERE id = ?', task.contactId).toArray()[0]
  if (!blocked || blocked.blocked_at !== null) return { created: false }
  if (task.donationId !== null && (task.kind === 'new_donation' || task.kind === 'success')) {
    const exists = sql.exec<{ id: number }>(
      "SELECT id FROM donations_tasks WHERE donation_id = ? AND kind = ?", task.donationId, task.kind).toArray()[0]
    if (exists) return { created: false }
  }
  if (task.donationId !== null && task.kind === 'followup') {
    const exists = sql.exec<{ id: number }>(
      'SELECT id FROM donations_tasks WHERE donation_id = ? AND stage = ?', task.donationId, task.stage).toArray()[0]
    if (exists) return { created: false }
  }
  if (task.donationId !== null && task.kind === 'proof') {
    // One open review task per donation: another proof while one waits adds nothing to chase.
    const exists = sql.exec<{ id: number }>(
      "SELECT id FROM donations_tasks WHERE donation_id = ? AND kind = 'proof' AND state = 'open'", task.donationId).toArray()[0]
    if (exists) return { created: false }
  }
  if (task.occurrenceId != null) {
    const exists = sql.exec<{ id: number }>(
      'SELECT id FROM donations_tasks WHERE occurrence_id = ? AND contact_id = ?', task.occurrenceId, task.contactId).toArray()[0]
    if (exists) return { created: false }
  }
  sql.exec(
    `INSERT INTO donations_tasks (kind, donation_id, contact_id, schedule_id, occurrence_id, stage, template_id, template_name,
       message, assignee, appear_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    task.kind, task.donationId, task.contactId, task.scheduleId ?? null, task.occurrenceId ?? null, task.stage ?? null,
    task.templateId ?? null, task.templateName ?? '', task.message, task.assignee ?? null, task.appearAt ?? now, now, now)
  return { created: true }
}

/** The template a kind uses: the stage's own for follow-ups, otherwise the first template of the kind. */
export function templateFor(sql: SqlStorage, kind: TaskKind, stage: number | null = null): { id: number; name: string; body: string } | null {
  const row = stage !== null
    ? sql.exec<{ id: number; name: string; body: string }>(
      'SELECT id, name, body FROM donations_task_templates WHERE kind = ? AND stage = ? ORDER BY id LIMIT 1', kind, stage).toArray()[0]
    : sql.exec<{ id: number; name: string; body: string }>(
      'SELECT id, name, body FROM donations_task_templates WHERE kind = ? ORDER BY id LIMIT 1', kind).toArray()[0]
  return row ?? null
}

/** The task a checkout creates: a new-donation message for the assigned CS, about the donor's own donation. */
export function taskForNewDonation(sql: SqlStorage, donationId: number, now: number) {
  const donation = sql.exec<{ whatsapp: string; name: string; salutation: string; user_id: number | null; assigned_cs: number | null }>(
    'SELECT whatsapp, name, salutation, user_id, assigned_cs FROM donations_donations WHERE id = ?', donationId).toArray()[0]
  if (!donation) return
  const contact = contactOfDonation(sql, donation, now)
  if (!contact || contact.blocked) return
  const template = templateFor(sql, 'new_donation')
  if (!template) return
  const message = renderForDonation(sql, template.body, donationId, csNameFor(sql, donationId))
  if (!message) return
  insertTask(sql, {
    kind: 'new_donation', donationId, contactId: contact.id, templateId: template.id, templateName: template.name,
    message, assignee: donation.assigned_cs,
  }, now)
}

/** The task a donor-uploaded proof creates: a review reminder for the assigned CS (or anyone). */
export function taskForProof(sql: SqlStorage, donationId: number, now: number) {
  const donation = sql.exec<{ whatsapp: string; name: string; salutation: string; user_id: number | null; assigned_cs: number | null }>(
    'SELECT whatsapp, name, salutation, user_id, assigned_cs FROM donations_donations WHERE id = ?', donationId).toArray()[0]
  if (!donation) return
  const contact = contactOfDonation(sql, donation, now)
  if (!contact || contact.blocked) return
  const template = templateFor(sql, 'proof')
  if (!template) return
  const message = renderForDonation(sql, template.body, donationId, csNameFor(sql, donationId))
  if (!message) return
  insertTask(sql, {
    kind: 'proof', donationId, contactId: contact.id, templateId: template.id, templateName: template.name,
    message, assignee: donation.assigned_cs,
  }, now)
}

/** The task a settlement creates: the thank-you with the receipt link. A duplicate confirmation creates
 *  nothing (the dedupe holds), so one paid donation means one success task. */
export function taskForSuccess(sql: SqlStorage, donationId: number, now: number) {
  const donation = sql.exec<{ whatsapp: string; name: string; salutation: string; user_id: number | null; assigned_cs: number | null }>(
    'SELECT whatsapp, name, salutation, user_id, assigned_cs FROM donations_donations WHERE id = ?', donationId).toArray()[0]
  if (!donation) return
  const contact = contactOfDonation(sql, donation, now)
  if (!contact || contact.blocked) return
  const template = templateFor(sql, 'success')
  if (!template) return
  const message = renderForDonation(sql, template.body, donationId, csNameFor(sql, donationId))
  if (!message) return
  insertTask(sql, {
    kind: 'success', donationId, contactId: contact.id, templateId: template.id, templateName: template.name,
    message, assignee: donation.assigned_cs,
  }, now)
}

const taskView = (row: {
  id: number; kind: string; stage: number | null; template_name: string; donation_id: number | null; invoice: string | null
  campaign_title: string | null; amount: string | null; currency: 'IDR' | 'MYR' | null; contact_id: number; contact_name: string
  contact_salutation: string; whatsapp: string; schedule_id: number | null; occurrence_id: number | null; assignee: number | null
  assignee_name: string | null; state: string; result_note: string; appear_at: number; created_at: number
  acted_at: number | null; actor_name: string | null
}): TaskView => ({
  id: row.id,
  kind: row.kind as TaskKind,
  stage: row.stage,
  templateName: row.template_name,
  donationId: row.donation_id,
  invoice: row.invoice,
  campaignTitle: row.campaign_title,
  amount: row.amount,
  currency: row.currency,
  contactId: row.contact_id,
  contactName: row.contact_name,
  contactSalutation: row.contact_salutation,
  whatsapp: row.whatsapp,
  scheduleId: row.schedule_id,
  occurrenceId: row.occurrence_id,
  assignee: row.assignee,
  assigneeName: row.assignee_name,
  state: row.state as TaskView['state'],
  resultNote: row.result_note,
  appearAt: row.appear_at,
  createdAt: row.created_at,
  actedAt: row.acted_at,
  actorName: row.actor_name,
})

type TaskRow = Parameters<typeof taskView>[0]

const SELECT = `SELECT t.id, t.kind, t.stage, t.template_name, t.donation_id, d.invoice, c.title AS campaign_title,
       d.payable AS amount, d.currency, t.contact_id, co.name AS contact_name, co.salutation AS contact_salutation,
       co.whatsapp, t.schedule_id, t.occurrence_id, t.assignee,
       coalesce(party.name, nullif(staff.display_name, ''), staff.username) AS assignee_name,
       t.state, t.result_note, t.appear_at, t.created_at, t.acted_at, coalesce(actor_party.name, nullif(actor.display_name, ''), actor.username) AS actor_name
   FROM donations_tasks AS t
   JOIN donations_contacts AS co ON co.id = t.contact_id
   LEFT JOIN donations_donations AS d ON d.id = t.donation_id
   LEFT JOIN donations_campaigns AS c ON c.id = d.campaign_id
   LEFT JOIN users AS staff ON staff.id = t.assignee
   LEFT JOIN donations_parties AS party ON party.user_id = staff.id
   LEFT JOIN users AS actor ON actor.id = t.acted_by
   LEFT JOIN donations_parties AS actor_party ON actor_party.user_id = actor.id`

/** Who may work the task list: an administrator sees everything; a CS sees their own tasks and the unassigned
 *  ones. A plain member is answered like a stranger. */
const taskScope = (sql: SqlStorage, userId: number): { admin: boolean } | DomainError => {
  const actor = actorOf(sql, userId)
  if (!actor) return { error: 'Masuk untuk melanjutkan.', status: 401 }
  if (actor.role !== 'admin' && actor.cs === null) return { error: 'Halaman ini khusus petugas.', status: 403 }
  return { admin: actor.role === 'admin' }
}

export type TaskTab = 'open' | 'later' | 'done'

/** The task list. `open` shows what is due now, `later` what exists but has not appeared yet, `done` the last
 *  hundred outcomes. Before listing, open waiting tasks that lost their eligibility are dropped: a gift paid
 *  meanwhile, a contact that opted out of reminders or was blocked never reaches the CS's list. */
export function listTasks(sql: SqlStorage, userId: number, tab: TaskTab, kind: TaskKind | 'all'): TaskView[] | DomainError {
  const scope = taskScope(sql, userId)
  if ('error' in scope) return scope
  if (tab === 'open' || tab === 'later') dropIneligible(sql, Date.now())
  const mine = scope.admin ? '' : ' AND (t.assignee IS NULL OR t.assignee = ?)'
  const args: unknown[] = scope.admin ? [] : [userId]
  const kindWhere = kind === 'all' ? '' : ' AND t.kind = ?'
  if (kind !== 'all') args.push(kind)
  const now = Date.now()
  const where = tab === 'open'
    ? `t.state = 'open' AND t.appear_at <= ${now}`
    : tab === 'later'
      ? `t.state = 'open' AND t.appear_at > ${now}`
      : `t.state IN ('sent', 'skipped', 'dropped', 'cancelled')`
  const order = tab === 'done' ? 't.acted_at DESC, t.id DESC LIMIT 100' : 't.appear_at, t.id LIMIT 200'
  return sql.exec<TaskRow>(`${SELECT} WHERE ${where}${mine}${kindWhere} ORDER BY ${order}`, ...args).toArray().map(taskView)
}

/** Drops open tasks whose eligibility has gone: the donation is no longer waiting (paid, reversed, expired
 *  counts as gone for a reminder), or the contact opted out of reminders or was blocked. Own-donation tasks
 *  (invoice link, thanks) survive an opt-out — only a block or a vanished donation drops them. */
function dropIneligible(sql: SqlStorage, now: number) {
  sql.exec(
    `UPDATE donations_tasks SET state = 'dropped', result_note = 'Gugur: donasi sudah tidak menunggu pembayaran.', updated_at = ?
     WHERE state = 'open' AND kind IN ('followup', 'new_donation')
       AND donation_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM donations_donations AS d WHERE d.id = donations_tasks.donation_id AND d.status = 'pending')`, now)
  sql.exec(
    `UPDATE donations_tasks SET state = 'dropped', result_note = 'Gugur: nomor diblokir.', updated_at = ?
     WHERE state = 'open' AND EXISTS (SELECT 1 FROM donations_contacts AS c WHERE c.id = donations_tasks.contact_id AND c.blocked_at IS NOT NULL)`, now)
  sql.exec(
    `UPDATE donations_tasks SET state = 'dropped', result_note = 'Gugur: kontak berhenti berlangganan.', updated_at = ?
     WHERE state = 'open' AND kind IN ('followup', 'broadcast')
       AND EXISTS (SELECT 1 FROM donations_contacts AS c WHERE c.id = donations_tasks.contact_id AND c.opted_out_at IS NOT NULL)`, now)
}

/** One task as the compose dialog shows it, with the checks rechecked right now. A task that fails its checks
 *  is dropped on the spot and answered as gone: a stale reminder must not be sent. */
export function taskDetail(sql: SqlStorage, userId: number, id: number): TaskDetail | DomainError {
  const scope = taskScope(sql, userId)
  if ('error' in scope) return scope
  const row = sql.exec<TaskRow>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
  if (!row) return { error: 'Tugas tidak ditemukan.', status: 404 }
  if (!scope.admin && row.assignee !== null && row.assignee !== userId) return { error: 'Tugas tidak ditemukan.', status: 404 }
  if (row.state !== 'open') return { error: 'Tugas ini sudah ditangani.', status: 409 }
  const view = taskView(row)
  const recipient = recipientState(sql, row.contact_id)
  const donation = row.donation_id
    ? sql.exec<{ status: string }>('SELECT status FROM donations_donations WHERE id = ?', row.donation_id).toArray()[0]
    : null
  const checks: { label: string; ok: boolean }[] = []
  const reminder = view.kind === 'followup' || view.kind === 'broadcast'
  if (recipient) {
    checks.push({ label: 'Nomor tidak diblokir', ok: !recipient.blocked })
    if (reminder) checks.push({ label: 'Belum berhenti berlangganan', ok: !recipient.optedOut })
  }
  if (view.kind === 'followup' || view.kind === 'new_donation') {
    checks.push({ label: 'Donasi masih menunggu pembayaran', ok: donation?.status === 'pending' })
  }
  if (checks.some(check => !check.ok)) {
    drop(sql, id, reminder && recipient?.optedOut ? 'Gugur: kontak berhenti berlangganan.' : 'Gugur: syarat pengiriman tidak terpenuhi.', now2())
    return { error: 'Tugas ini sudah tidak bisa dikirim.', status: 409 }
  }
  const message = sql.exec<{ message: string }>('SELECT message FROM donations_tasks WHERE id = ?', id).one().message
  return { task: view, message, checks }
}

const now2 = () => Date.now()

function drop(sql: SqlStorage, id: number, note: string, now: number) {
  sql.exec("UPDATE donations_tasks SET state = 'dropped', result_note = ?, updated_at = ? WHERE id = ?", note, now, id)
}

/** Marks a task sent or skipped — the only thing that changes the follow-up flag. Eligibility is rechecked
 *  here a second time: between showing and marking, the donation may have been paid or the contact opted out,
 *  and either drops the task instead of letting the mark through. */
export function markTask(sql: SqlStorage, userId: number, id: number, value: unknown): TaskView | DomainError {
  const input = taskMarkInput(value)
  if (!input) return { error: 'Input penandaan tidak valid.', status: 400 }
  const scope = taskScope(sql, userId)
  if ('error' in scope) return scope
  const row = sql.exec<TaskRow>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
  if (!row) return { error: 'Tugas tidak ditemukan.', status: 404 }
  if (!scope.admin && row.assignee !== null && row.assignee !== userId) return { error: 'Tugas tidak ditemukan.', status: 404 }
  if (row.state !== 'open') return { error: 'Tugas ini sudah ditangani.', status: 409 }
  const actor = actorOf(sql, userId)!
  const now = Date.now()
  const recipient = recipientState(sql, row.contact_id)
  const donation = row.donation_id
    ? sql.exec<{ status: string }>('SELECT status FROM donations_donations WHERE id = ?', row.donation_id).toArray()[0]
    : null
  const reminder = row.kind === 'followup' || row.kind === 'broadcast'
  if (recipient?.blocked) {
    drop(sql, id, 'Gugur: nomor diblokir.', now)
    return { error: 'Nomor ini diblokir; tugas digugurkan.', status: 409 }
  }
  if (reminder && recipient?.optedOut) {
    drop(sql, id, 'Gugur: kontak berhenti berlangganan.', now)
    return { error: 'Kontak berhenti berlangganan; tugas digugurkan.', status: 409 }
  }
  if ((row.kind === 'followup' || row.kind === 'new_donation') && donation?.status !== 'pending') {
    drop(sql, id, 'Gugur: donasi sudah tidak menunggu pembayaran.', now)
    return { error: 'Donasi sudah tidak menunggu pembayaran; tugas digugurkan.', status: 409 }
  }
  const state = input.result === 'sent' ? 'sent' : 'skipped'
  sql.exec(
    'UPDATE donations_tasks SET state = ?, result_note = ?, final_message = ?, acted_by = ?, acted_at = ?, updated_at = ? WHERE id = ?',
    state, input.reason ?? '', input.message ?? null, userId, now, now, id)
  const updated = sql.exec<TaskRow>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
  return taskView(updated)
}

/** A CS asks for a fresh invoice link for one donation: a new capability is minted (stored as a hash only) and
 *  the task holds the message with the new link. The hash is derived before the transaction opens — the only
 *  awaited work, depending on no database state, exactly as the checkout does. */
export async function createReceiptLinkTask(storage: Storage, userId: number, donationId: number): Promise<{ task: TaskView } | DomainError> {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  const token = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const tokenHash = await hashToken(token)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = taskScope(sql, userId)
    if ('error' in scope) return scope
    const donation = sql.exec<{ id: number; invoice: string; whatsapp: string; name: string; salutation: string; user_id: number | null; assigned_cs: number | null; status: string }>(
      'SELECT id, invoice, whatsapp, name, salutation, user_id, assigned_cs, status FROM donations_donations WHERE id = ?', donationId).toArray()[0]
    if (!donation) return { error: 'Donasi tidak ditemukan.', status: 404 }
    if (!scope.admin && donation.assigned_cs !== userId) return { error: 'Donasi tidak ditemukan.', status: 404 }
    if (donation.status !== 'pending') return { error: 'Donasi ini tidak lagi menunggu pembayaran.', status: 409 }
    const contact = contactOfDonation(sql, donation, Date.now())
    if (!contact) return { error: 'Nomor donatur tidak bisa dijadikan kontak.', status: 400 }
    if (contact.blocked) return { error: 'Nomor ini diblokir.', status: 409 }
    const template = templateFor(sql, 'receipt_link')
    if (!template) return { error: 'Template tautan invoice belum ada.', status: 409 }
    const now = Date.now()
    sql.exec('INSERT INTO donations_invoice_capabilities (donation_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
      donationId, tokenHash, now + CAPABILITY_TTL, now)
    const message = renderForDonation(sql, template.body, donationId, csNameFor(sql, donationId), {
      tautan_invoice: `/invoice/${donation.invoice}#${token}`,
    })
    if (!message) return { error: 'Pesan tidak bisa disusun.', status: 409 }
    insertTask(sql, {
      kind: 'receipt_link', donationId, contactId: contact.id, templateId: template.id, templateName: template.name,
      message, assignee: donation.assigned_cs,
    }, now)
    const created = sql.exec<{ id: number }>(
      `SELECT id FROM donations_tasks WHERE donation_id = ? AND kind = 'receipt_link' ORDER BY id DESC LIMIT 1`, donationId).toArray()[0]
    const row = sql.exec<TaskRow>(`${SELECT} WHERE t.id = ?`, created.id).toArray()[0]
    return { task: taskView(row) }
  })
}

/** The message templates, administrator only. */
export function listTemplates(sql: SqlStorage, userId: number): TemplateView[] | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  return sql.exec<{ id: number; kind: string; stage: number | null; name: string; body: string; updated_at: number }>(
    'SELECT id, kind, stage, name, body, updated_at FROM donations_task_templates ORDER BY kind, stage, id').toArray()
    .map(row => ({ id: row.id, kind: row.kind as TaskKind, stage: row.stage, name: row.name, body: row.body, updatedAt: row.updated_at }))
}

export function updateTemplate(sql: SqlStorage, userId: number, id: number, input: TemplateInput): TemplateView | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  const taken = sql.exec<{ id: number }>('SELECT id FROM donations_task_templates WHERE name = ? AND id != ?', input.name, id).toArray()[0]
  if (taken) return { error: 'Nama template sudah dipakai.', status: 409 }
  const changed = sql.exec(
    'UPDATE donations_task_templates SET kind = ?, stage = ?, name = ?, body = ?, updated_at = ? WHERE id = ?',
    input.kind, input.stage, input.name, input.body, Date.now(), id).rowsWritten > 0
  if (!changed) return { error: 'Template tidak ditemukan.', status: 404 }
  const row = sql.exec<{ id: number; kind: string; stage: number | null; name: string; body: string; updated_at: number }>(
    'SELECT id, kind, stage, name, body, updated_at FROM donations_task_templates WHERE id = ?', id).one()
  return { id: row.id, kind: row.kind as TaskKind, stage: row.stage, name: row.name, body: row.body, updatedAt: row.updated_at }
}

/** The team home's in-app alerts (INVENTORY 7.7): counts, not sends — no email, WhatsApp or Telegram leaves the
 *  release. An administrator sees the whole operation; a CS their own assignments. */
export type TeamAlerts = {
  /** Donations still waiting for money. */
  donationsWaiting: number
  /** Waiting donations that already carry donor evidence. */
  proofsWaiting: number
  /** Open tasks due now. */
  tasksDue: number
  /** Open tasks due by the end of the WIB day. */
  tasksToday: number
}

/** The instant the current WIB day ends, as epoch milliseconds. */
export const endOfWibDay = (now: number): number => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  return Date.parse(`${parts}T23:59:59.999+07:00`)
}

export function teamAlerts(sql: SqlStorage, userId: number): TeamAlerts | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor) return { error: 'Masuk untuk melanjutkan.', status: 401 }
  if (actor.role !== 'admin' && actor.cs === null) return { error: 'Halaman ini khusus petugas.', status: 403 }
  const mine = actor.role === 'admin' ? '' : ' AND d.assigned_cs = ?'
  const mineArgs: unknown[] = actor.role === 'admin' ? [] : [userId]
  const now = Date.now()
  const waiting = sql.exec<{ n: number }>(
    `SELECT COUNT(*) AS n FROM donations_donations AS d WHERE d.status = 'pending'${mine}`, ...mineArgs).one().n
  const proofs = sql.exec<{ n: number }>(
    `SELECT COUNT(*) AS n FROM donations_donations AS d
     WHERE d.status = 'pending' AND EXISTS (SELECT 1 FROM donations_donation_proofs AS p WHERE p.donation_id = d.id)${mine}`, ...mineArgs).one().n
  const scope = actor.role === 'admin' ? '' : ' AND (t.assignee IS NULL OR t.assignee = ?)'
  const scopeArgs: unknown[] = actor.role === 'admin' ? [] : [userId]
  const due = sql.exec<{ n: number }>(
    `SELECT COUNT(*) AS n FROM donations_tasks AS t WHERE t.state = 'open' AND t.appear_at <= ?${scope}`, now, ...scopeArgs).one().n
  const today = sql.exec<{ n: number }>(
    `SELECT COUNT(*) AS n FROM donations_tasks AS t WHERE t.state = 'open' AND t.appear_at <= ?${scope}`, endOfWibDay(now), ...scopeArgs).one().n
  return { donationsWaiting: waiting, proofsWaiting: proofs, tasksDue: due, tasksToday: today }
}
