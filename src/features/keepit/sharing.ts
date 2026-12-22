// Sharing a list (docs/keepit/SPEC.md, "Shared lists"): invitations and members. Runs inside the Durable Object. No email
// is sent: the app shows an invitation to the invited person in its Lists tab.
import { loginValue, reserveAttemptKeys } from '@/features/auth/server'
import type { Collaborators, Invitation, ListRole, MemberChange, NewCollaborator, Person } from './contract'
import { notFound, type Failure } from './failure'
import { newId } from './ids'
import { TOO_MANY } from './keys'
import { findList, manageError } from './lists'

/** In 15 minutes, per person: an answer tells whether an email has an account here. */
const MAX_INVITATIONS = 20

type Account = { user_id: number; email: string; display_name: string | null; avatar_url: string | null }
const ACCOUNT = 'u.id AS user_id, u.email, u.display_name, u.avatar_url'
/** Accounts sign in by email, so one without a name shows only the part before the @. */
const nameOf = ({ display_name, email }: Account) => display_name || email.split('@')[0]!
const person = (row: Account, withEmail: boolean): Person => ({ id: String(row.user_id), name: nameOf(row), email: withEmail ? row.email : null, image: row.avatar_url || null })

/** Who is in the list. Emails and open invitations are for its owner only. */
export function collaboratorsOf(sql: SqlStorage, userId: number, listId: string): Collaborators | Failure {
  const list = findList(sql, userId, listId)
  if (!list) return notFound('List')
  const isOwner = list.role === 'owner'
  const members = sql.exec<Account & { role: ListRole; added_at: string }>(`SELECT ${ACCOUNT}, m.role, m.added_at FROM kp_list_members m JOIN users u ON u.id = m.user_id
    WHERE m.list_id = ? ORDER BY m.added_at, u.id`, listId).toArray()
  const invited = isOwner ? sql.exec<Account & { id: string; role: ListRole; status: 'pending' | 'declined'; invited_at: string }>(`SELECT ${ACCOUNT}, v.id, v.role, v.status, v.invited_at
    FROM kp_list_invites v JOIN users u ON u.id = v.user_id WHERE v.list_id = ? ORDER BY v.invited_at, v.id`, listId).toArray() : []
  return {
    collaborators: [
      ...members.map(row => ({
        id: String(row.user_id), userId: String(row.user_id), role: row.role, status: 'accepted' as const,
        addedAt: new Date(row.added_at), invitedAt: new Date(row.added_at), user: person(row, isOwner),
      })),
      // Their name is theirs to show, by accepting.
      ...invited.map(row => ({
        id: row.id, userId: String(row.user_id), role: row.role, status: row.status,
        addedAt: new Date(row.invited_at), invitedAt: new Date(row.invited_at), user: { ...person(row, true), name: 'Invited', image: null },
      })),
    ],
    owner: person(sql.exec<Account>(`SELECT ${ACCOUNT} FROM users u WHERE u.id = ?`, list.user_id).one(), isOwner),
  }
}

/** Invites an account of this server. Somebody who declined may be asked again. */
export function invite(storage: DurableObjectStorage, userId: number, { listId, email, role }: NewCollaborator): { invitationId: string } | Failure {
  const { sql } = storage
  const list = findList(sql, userId, listId)
  const error = manageError(list)
  if (error) return error
  if (list!.query !== null) return { error: 'BAD_REQUEST', message: 'Only manual lists can be shared.' }
  if (storage.transactionSync(() => reserveAttemptKeys(sql, [[`keepit-invite:${userId}`, MAX_INVITATIONS]]))) return TOO_MANY
  const address = loginValue(email)
  const invited = address === null ? undefined : sql.exec<{ id: number }>('SELECT id FROM users WHERE email = ? AND active = 1', address).toArray()[0]?.id
  if (invited === undefined) return { error: 'NOT_FOUND', message: 'No account on this server has that email address.' }
  if (invited === userId) return { error: 'BAD_REQUEST', message: 'This list is already yours.' }
  if (sql.exec('SELECT 1 FROM kp_list_members WHERE list_id = ? AND user_id = ?', listId, invited).toArray().length) return { error: 'BAD_REQUEST', message: 'This person is already in the list.' }
  // Changes nothing when an open invitation is there, and then returns nothing.
  const made = sql.exec<{ id: string }>(`INSERT INTO kp_list_invites (id, list_id, user_id, role, status, invited_at) VALUES (?, ?, ?, ?, 'pending', ?)
    ON CONFLICT (list_id, user_id) DO UPDATE SET role = excluded.role, status = 'pending', invited_at = excluded.invited_at WHERE status = 'declined'
    RETURNING id`, newId(), listId, invited, role, new Date().toISOString()).toArray()[0]
  return made ? { invitationId: made.id } : { error: 'BAD_REQUEST', message: 'This person already has an open invitation.' }
}

export const pendingInvitations = (sql: SqlStorage, userId: number): Invitation[] =>
  sql.exec<Account & { id: string; list_id: string; role: ListRole; invited_at: string; name: string; icon: string; description: string | null }>(`SELECT ${ACCOUNT},
      v.id, v.list_id, v.role, v.invited_at, l.name, l.icon, l.description
    FROM kp_list_invites v JOIN kp_lists l ON l.id = v.list_id JOIN users u ON u.id = l.user_id
    WHERE v.user_id = ? AND v.status = 'pending' ORDER BY v.invited_at DESC, v.id`, userId).toArray().map(row => ({
    id: row.id, listId: row.list_id, role: row.role, invitedAt: new Date(row.invited_at),
    list: { id: row.list_id, name: row.name, icon: row.icon, description: row.description, owner: { id: String(row.user_id), name: nameOf(row), email: row.email } },
  }))

type Invite = { list_id: string; user_id: number; role: ListRole; status: 'pending' | 'declined'; owner_id: number }
/** An invitation, for the invited person and the list's owner. */
function inviteOf(sql: SqlStorage, userId: number, id: string): Invite | null {
  const row = sql.exec<Invite>('SELECT v.list_id, v.user_id, v.role, v.status, l.user_id AS owner_id FROM kp_list_invites v JOIN kp_lists l ON l.id = v.list_id WHERE v.id = ?', id).toArray()[0]
  return row && (row.user_id === userId || row.owner_id === userId) ? row : null
}

/** The invited person's answer. */
export function answerInvitation(sql: SqlStorage, userId: number, id: string, accept: boolean): null | Failure {
  const found = inviteOf(sql, userId, id)
  if (!found) return notFound('Invitation')
  if (found.user_id !== userId) return { error: 'FORBIDDEN', message: 'Only the invited person can answer an invitation.' }
  if (found.status !== 'pending') return { error: 'BAD_REQUEST', message: 'This invitation is no longer open.' }
  if (accept) {
    sql.exec('INSERT INTO kp_list_members (list_id, user_id, role, added_at) VALUES (?, ?, ?, ?)', found.list_id, userId, found.role, new Date().toISOString())
    sql.exec('DELETE FROM kp_list_invites WHERE id = ?', id)
  } else sql.exec("UPDATE kp_list_invites SET status = 'declined' WHERE id = ?", id)
  return null
}

export function revokeInvitation(sql: SqlStorage, userId: number, id: string): null | Failure {
  const found = inviteOf(sql, userId, id)
  if (!found) return notFound('Invitation')
  if (found.owner_id !== userId) return { error: 'FORBIDDEN', message: 'Only the owner of the list can take back an invitation.' }
  sql.exec('DELETE FROM kp_list_invites WHERE id = ?', id)
  return null
}

/** Gives a member another role, or takes them out (`role` null). Their bookmarks leave the list with them (a trigger, schema.ts). */
export function changeMember(sql: SqlStorage, userId: number, { listId, memberId, role }: MemberChange): null | Failure {
  const error = manageError(findList(sql, userId, listId))
  if (error) return error
  const changed = role === null ? sql.exec('DELETE FROM kp_list_members WHERE list_id = ? AND user_id = ? RETURNING user_id', listId, memberId)
    : sql.exec('UPDATE kp_list_members SET role = ? WHERE list_id = ? AND user_id = ? RETURNING user_id', role, listId, memberId)
  return changed.toArray().length ? null : notFound('Collaborator')
}

export function leaveList(sql: SqlStorage, userId: number, listId: string): null | Failure {
  const list = findList(sql, userId, listId)
  if (!list) return notFound('List')
  if (list.role === 'owner') return { error: 'BAD_REQUEST', message: "You can't leave your own list. Delete it instead." }
  sql.exec('DELETE FROM kp_list_members WHERE list_id = ? AND user_id = ?', listId, userId)
  return null
}
