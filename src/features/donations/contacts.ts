// Contacts and groups (docs/donations/DESIGN.md §5, INVENTORY 8.1–8.2): the recipients CS messages and
// scheduled broadcasts may reach. One WhatsApp number is one contact, stored normalized (country code first,
// no `+`, no leading 0 — `whatsappNumber` in whatsapp.ts). Two holds keep the expansion safe: `opted_out_at`
// holds scheduled and group messages back (a task about the donor's own donation still goes), `blocked_at`
// never contacts the number again at all. Groups marked `cs_visible` are the ones a CS may see and message;
// the rest are administrator bookkeeping. Runs inside the Durable Object.
import type { Contact, ContactGroup, ContactInput, ContactList, DomainError, GroupInput } from './contract'
import { groupInput } from './contract'
import { actorOf, type Actor } from './accounts'
import { whatsappNumber } from './whatsapp'

export type { Contact, ContactGroup, ContactInput, ContactList, GroupInput }

/** Contacts are staff work: an administrator, or a CS. A plain member is answered like a stranger. */
export const staffActor = (sql: SqlStorage, userId: number): Actor | DomainError => {
  const actor = actorOf(sql, userId)
  if (!actor) return { error: 'Masuk untuk melanjutkan.', status: 401 }
  if (actor.role !== 'admin' && actor.cs === null) return { error: 'Halaman ini khusus petugas.', status: 403 }
  return actor
}

/** A WhatsApp number a message may be composed to: an Indonesian mobile (`628…`). Anything else — a landline
 *  prefix, another country — is refused at the door, because a `wa.me` link to it cannot be trusted. */
export const isMobile = (whatsapp: string): boolean => /^628\d{7,11}$/.test(whatsapp)

const groupRow = (row: { id: number; name: string; cs_visible: number; members: number; opted_out: number }): ContactGroup => ({
  id: row.id, name: row.name, csVisible: row.cs_visible === 1, members: row.members, optedOut: row.opted_out,
})

const contactRow = (row: {
  id: number; whatsapp: string; name: string; salutation: string; source: string
  opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number
}, groups: { id: number; name: string }[]): Contact => ({
  id: row.id, whatsapp: row.whatsapp, name: row.name, salutation: row.salutation,
  source: row.source as Contact['source'], groups,
  optedOut: row.opted_out_at !== null, optOutNote: row.opt_out_note,
  blocked: row.blocked_at !== null, blockedNote: row.blocked_note,
  createdAt: row.created_at,
})

const groupMemberships = (sql: SqlStorage, contactId: number, visibleTo: 'admin' | 'cs') =>
  sql.exec<{ id: number; name: string }>(
    `SELECT g.id, g.name FROM donations_contact_members AS m
     JOIN donations_contact_groups AS g ON g.id = m.group_id
     WHERE m.contact_id = ?${visibleTo === 'cs' ? ' AND g.cs_visible = 1' : ''}
     ORDER BY g.name`, contactId).toArray()

/** The groups the actor may see: all of them for an administrator, only the `cs_visible` ones for a CS —
 *  with how many members each has and how many of those hold scheduled messages back. */
export function listGroups(sql: SqlStorage, userId: number): ContactGroup[] | DomainError {
  const actor = staffActor(sql, userId)
  if ('error' in actor) return actor
  return sql.exec<{ id: number; name: string; cs_visible: number; members: number; opted_out: number }>(
    `SELECT g.id, g.name, g.cs_visible,
            (SELECT COUNT(*) FROM donations_contact_members AS m JOIN donations_contacts AS c ON c.id = m.contact_id
             WHERE m.group_id = g.id) AS members,
            (SELECT COUNT(*) FROM donations_contact_members AS m JOIN donations_contacts AS c ON c.id = m.contact_id
             WHERE m.group_id = g.id AND c.opted_out_at IS NOT NULL) AS opted_out
     FROM donations_contact_groups AS g
     ${actor.role === 'admin' ? '' : 'WHERE g.cs_visible = 1'}
     ORDER BY g.name`).toArray().map(groupRow)
}

export type ContactFilter = { group: number | 'all'; q: string; status: 'all' | 'on' | 'off' }

/** The contact list: an administrator sees everything, a CS only the contacts that belong to at least one
 *  `cs_visible` group. Search matches the name or any typing of the number; `status` facets the holds. */
export function listContacts(sql: SqlStorage, userId: number, filter: ContactFilter): ContactList | DomainError {
  const actor = staffActor(sql, userId)
  if ('error' in actor) return actor
  const groups = listGroups(sql, userId)
  if ('error' in groups) return groups
  const cs = actor.role !== 'admin'
  const where: string[] = []
  const args: unknown[] = []
  if (cs) {
    where.push(`EXISTS (SELECT 1 FROM donations_contact_members AS vm JOIN donations_contact_groups AS vg ON vg.id = vm.group_id
                WHERE vm.contact_id = c.id AND vg.cs_visible = 1)`)
  }
  if (filter.group !== 'all') {
    where.push('EXISTS (SELECT 1 FROM donations_contact_members AS fm WHERE fm.contact_id = c.id AND fm.group_id = ?)')
    args.push(filter.group)
  }
  if (filter.status === 'on') where.push('c.opted_out_at IS NULL')
  if (filter.status === 'off') where.push('c.opted_out_at IS NOT NULL')
  if (filter.q) {
    const digits = filter.q.replace(/\D/g, '')
    if (digits) {
      const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
      where.push('(c.name LIKE ? OR c.whatsapp LIKE ?)')
      args.push(`%${filter.q}%`, `%${normalized}%`)
    } else {
      where.push('c.name LIKE ?')
      args.push(`%${filter.q}%`)
    }
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const rows = sql.exec<{
    id: number; whatsapp: string; name: string; salutation: string; source: string
    opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number
  }>(
    `SELECT c.* FROM donations_contacts AS c ${whereSql} ORDER BY c.name, c.id LIMIT 500`, ...args).toArray()
  // Paid donations matched by the number: the count and the total per currency (the larger total wins when a
  // donor somehow gave in both).
  const stats = new Map(sql.exec<{ whatsapp: string; n: number; currency: 'IDR' | 'MYR'; total: string }>(
    `SELECT whatsapp, COUNT(*) AS n, currency, total FROM (
       SELECT whatsapp, currency, SUM(CAST(payable AS REAL)) AS total, COUNT(*) AS n
       FROM donations_donations WHERE status = 'paid' GROUP BY whatsapp, currency)
     ORDER BY total DESC`).toArray().map(r => [r.whatsapp, r]))
  return {
    groups,
    total: rows.length,
    contacts: rows.map(row => {
      const stat = stats.get(row.whatsapp)
      return {
        ...contactRow(row, groupMemberships(sql, row.id, cs ? 'cs' : 'admin')),
        paidCount: stat?.n ?? 0,
        paidTotal: stat ? stat.total : null,
        currency: stat?.currency ?? null,
      }
    }),
  }
}

/** One contact for the editor sheet: the contact, its groups as the actor sees them, and every group it could
 *  join. A CS only ever sees `cs_visible` groups. */
export function contactDetail(sql: SqlStorage, userId: number, id: number):
  { contact: Contact; groups: ContactGroup[] } | DomainError {
  const actor = staffActor(sql, userId)
  if ('error' in actor) return actor
  const row = sql.exec<{
    id: number; whatsapp: string; name: string; salutation: string; source: string
    opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number
  }>('SELECT * FROM donations_contacts WHERE id = ?', id).toArray()[0]
  if (!row) return { error: 'Kontak tidak ditemukan.', status: 404 }
  const cs = actor.role !== 'admin'
  const memberships = groupMemberships(sql, id, cs ? 'cs' : 'admin')
  if (cs && memberships.length === 0) return { error: 'Kontak tidak ditemukan.', status: 404 }
  const groups = listGroups(sql, userId)
  if ('error' in groups) return groups
  return { contact: contactRow(row, memberships), groups }
}

const setMemberships = (sql: SqlStorage, contactId: number, groupIds: number[], visibleTo: 'admin' | 'cs', now: number, addOnly = false) => {
  const ids = [...new Set(groupIds)]
  if (ids.length) {
    const allowed = sql.exec<{ id: number }>(
      `SELECT id FROM donations_contact_groups WHERE id IN (${ids.map(() => '?').join(',')})${visibleTo === 'cs' ? ' AND cs_visible = 1' : ''}`,
      ...ids).toArray().map(g => g.id)
    for (const groupId of allowed) {
      sql.exec('INSERT INTO donations_contact_members (group_id, contact_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', groupId, contactId, now)
    }
  }
  if (addOnly) return
  // Groups the actor can see but the contact no longer belongs to are removed; groups they cannot see are left alone.
  const kept = ids.length ? ids : [0]
  sql.exec(
    `DELETE FROM donations_contact_members WHERE contact_id = ? AND group_id IN (
       SELECT id FROM donations_contact_groups WHERE id NOT IN (${kept.map(() => '?').join(',')})${visibleTo === 'cs' ? ' AND cs_visible = 1' : ''})`,
    contactId, ...kept)
}

/** Creates a contact, or — when the number is already recorded — adds it to the requested groups instead of
 *  making a second row for the same person. Returns `merged` so the UI can say so. */
export function createContact(sql: SqlStorage, userId: number, input: ContactInput): { contact: Contact; merged: boolean } | DomainError {
  const actor = staffActor(sql, userId)
  if ('error' in actor) return actor
  const cs = actor.role !== 'admin'
  const whatsapp = whatsappNumber(input.whatsapp ?? '')
  if (!whatsapp || !isMobile(whatsapp)) return { error: 'Nomor WhatsApp belum benar. Contoh: 081234567890.', status: 400 }
  const now = Date.now()
  const existing = sql.exec<{ id: number }>('SELECT id FROM donations_contacts WHERE whatsapp = ?', whatsapp).toArray()[0]
  if (existing) {
    // A number already recorded joins the requested groups; nothing it already belongs to is removed.
    setMemberships(sql, existing.id, input.groups, cs ? 'cs' : 'admin', now, true)
    const row = sql.exec<{ id: number; whatsapp: string; name: string; salutation: string; source: string; opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number }>(
      'SELECT * FROM donations_contacts WHERE id = ?', existing.id).toArray()[0]
    return { contact: contactRow(row, groupMemberships(sql, existing.id, cs ? 'cs' : 'admin')), merged: true }
  }
  const id = sql.exec<{ id: number }>(
    `INSERT INTO donations_contacts (whatsapp, name, salutation, source, opted_out_at, opt_out_note, blocked_at, blocked_note, created_at, updated_at)
     VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?) RETURNING id`,
    whatsapp, input.name, input.salutation ?? '',
    input.optedOut ? now : null, input.optedOut ? (input.optOutNote ?? '') : '',
    input.blocked ? now : null, input.blocked ? (input.blockedNote ?? '') : '', now, now).one().id
  setMemberships(sql, id, input.groups, cs ? 'cs' : 'admin', now)
  const row = sql.exec<{ id: number; whatsapp: string; name: string; salutation: string; source: string; opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number }>(
    'SELECT * FROM donations_contacts WHERE id = ?', id).toArray()[0]
  return { contact: contactRow(row, groupMemberships(sql, id, cs ? 'cs' : 'admin')), merged: false }
}

/** Updates a contact's fields and group memberships. Opting out or blocking records when and (optionally) why. */
export function updateContact(sql: SqlStorage, userId: number, id: number, input: ContactInput): Contact | DomainError {
  const actor = staffActor(sql, userId)
  if ('error' in actor) return actor
  const cs = actor.role !== 'admin'
  const row = sql.exec<{ id: number; whatsapp: string }>('SELECT id, whatsapp FROM donations_contacts WHERE id = ?', id).toArray()[0]
  if (!row) return { error: 'Kontak tidak ditemukan.', status: 404 }
  const memberships = groupMemberships(sql, id, cs ? 'cs' : 'admin')
  if (cs && memberships.length === 0) return { error: 'Kontak tidak ditemukan.', status: 404 }
  const whatsapp = whatsappNumber(input.whatsapp ?? '')
  if (!whatsapp || !isMobile(whatsapp)) return { error: 'Nomor WhatsApp belum benar. Contoh: 081234567890.', status: 400 }
  if (whatsapp !== row.whatsapp) {
    const taken = sql.exec<{ id: number }>('SELECT id FROM donations_contacts WHERE whatsapp = ? AND id != ?', whatsapp, id).toArray()[0]
    if (taken) return { error: 'Nomor ini sudah tercatat untuk kontak lain.', status: 409 }
  }
  const now = Date.now()
  const current = sql.exec<{ opted_out_at: number | null; blocked_at: number | null }>(
    'SELECT opted_out_at, blocked_at FROM donations_contacts WHERE id = ?', id).toArray()[0]
  const optedOutAt = input.optedOut ? (current.opted_out_at ?? now) : null
  const blockedAt = input.blocked ? (current.blocked_at ?? now) : null
  sql.exec(
    `UPDATE donations_contacts SET whatsapp = ?, name = ?, salutation = ?, opted_out_at = ?, opt_out_note = ?, blocked_at = ?, blocked_note = ?, updated_at = ?
     WHERE id = ?`,
    whatsapp, input.name, input.salutation ?? '', optedOutAt, optedOutAt !== null ? (input.optOutNote ?? '') : '',
    blockedAt, blockedAt !== null ? (input.blockedNote ?? '') : '', now, id)
  setMemberships(sql, id, input.groups, cs ? 'cs' : 'admin', now)
  const updated = sql.exec<{ id: number; whatsapp: string; name: string; salutation: string; source: string; opted_out_at: number | null; opt_out_note: string; blocked_at: number | null; blocked_note: string; created_at: number }>(
    'SELECT * FROM donations_contacts WHERE id = ?', id).toArray()[0]
  return contactRow(updated, groupMemberships(sql, id, cs ? 'cs' : 'admin'))
}

/** Deletes a contact (administrator only). Its memberships go with it. */
export function deleteContact(sql: SqlStorage, userId: number, id: number): { ok: true } | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  const gone = sql.exec('DELETE FROM donations_contacts WHERE id = ?', id).rowsWritten > 0
  return gone ? { ok: true } : { error: 'Kontak tidak ditemukan.', status: 404 }
}

export function createGroup(sql: SqlStorage, userId: number, value: unknown): ContactGroup | DomainError {
  const input = groupInput(value)
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  if (!input) return { error: 'Input grup tidak valid.', status: 400 }
  const taken = sql.exec<{ id: number }>('SELECT id FROM donations_contact_groups WHERE name = ?', input.name).toArray()[0]
  if (taken) return { error: 'Nama grup sudah dipakai.', status: 409 }
  const id = sql.exec<{ id: number }>(
    'INSERT INTO donations_contact_groups (name, cs_visible, created_at) VALUES (?, ?, ?) RETURNING id',
    input.name, input.csVisible ? 1 : 0, Date.now()).one().id
  return { id, name: input.name, csVisible: input.csVisible, members: 0, optedOut: 0 }
}

export function updateGroup(sql: SqlStorage, userId: number, id: number, value: unknown): ContactGroup | DomainError {
  const input = groupInput(value)
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  if (!input) return { error: 'Input grup tidak valid.', status: 400 }
  const taken = sql.exec<{ id: number }>('SELECT id FROM donations_contact_groups WHERE name = ? AND id != ?', input.name, id).toArray()[0]
  if (taken) return { error: 'Nama grup sudah dipakai.', status: 409 }
  const changed = sql.exec('UPDATE donations_contact_groups SET name = ?, cs_visible = ? WHERE id = ?',
    input.name, input.csVisible ? 1 : 0, id).rowsWritten > 0
  if (!changed) return { error: 'Grup tidak ditemukan.', status: 404 }
  return groupRow(sql.exec<{ id: number; name: string; cs_visible: number; members: number; opted_out: number }>(
    `SELECT g.id, g.name, g.cs_visible,
            (SELECT COUNT(*) FROM donations_contact_members AS m WHERE m.group_id = g.id) AS members,
            (SELECT COUNT(*) FROM donations_contact_members AS m JOIN donations_contacts AS c ON c.id = m.contact_id
             WHERE m.group_id = g.id AND c.opted_out_at IS NOT NULL) AS opted_out
     FROM donations_contact_groups AS g WHERE g.id = ?`, id).one())
}

/** Deletes a group and, with it, the memberships (the contacts themselves stay). Administrator only. */
export function deleteGroup(sql: SqlStorage, userId: number, id: number): { ok: true } | DomainError {
  const actor = actorOf(sql, userId)
  if (!actor || actor.role !== 'admin') return { error: 'Halaman ini khusus petugas.', status: 403 }
  const gone = sql.exec('DELETE FROM donations_contact_groups WHERE id = ?', id).rowsWritten > 0
  return gone ? { ok: true } : { error: 'Grup tidak ditemukan.', status: 404 }
}

/** One safe recipient of a scheduled or group message: in the group, not opted out, not blocked. The expansion
 *  is recomputed from SQL every time it runs, so a contact that opted out after the task was made is skipped,
 *  never messaged. */
export function expandRecipients(sql: SqlStorage, groupId: number): { id: number; whatsapp: string; name: string; salutation: string }[] {
  return sql.exec<{ id: number; whatsapp: string; name: string; salutation: string }>(
    `SELECT c.id, c.whatsapp, c.name, c.salutation FROM donations_contact_members AS m
     JOIN donations_contacts AS c ON c.id = m.contact_id
     WHERE m.group_id = ? AND c.opted_out_at IS NULL AND c.blocked_at IS NULL
     ORDER BY c.name, c.id`, groupId).toArray()
}

/** What a task needs to recheck one recipient before it is shown or marked: the holds and the identity to
 *  compose with. Null when the contact is gone. */
export function recipientState(sql: SqlStorage, contactId: number):
  { whatsapp: string; name: string; salutation: string; optedOut: boolean; blocked: boolean } | null {
  const row = sql.exec<{ whatsapp: string; name: string; salutation: string; opted_out_at: number | null; blocked_at: number | null }>(
    'SELECT whatsapp, name, salutation, opted_out_at, blocked_at FROM donations_contacts WHERE id = ?', contactId).toArray()[0]
  return row ? {
    whatsapp: row.whatsapp, name: row.name, salutation: row.salutation,
    optedOut: row.opted_out_at !== null, blocked: row.blocked_at !== null,
  } : null
}
