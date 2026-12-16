// Checklists of a card and their items: create, rename, reorder, move items between the card's checklists, copy,
// complete, delete. Every write keeps the cached counts on the card and its checklists in step. Runs inside the
// Durable Object.
import { logActivity } from './activity'
import { recordCreate, replayCreate } from './task-creates'
import { notify } from './notifications'
import { cardLink } from './targets'
import { positionIn } from './boards'
import { recountChecklists } from './cards'
import type { Failure, Ok } from './contract'
import { TASK_LIMITS, type ChecklistChange, type ItemChange } from './contract-tasks'
import type { Person } from './person'
import { asPerson, cardChanged, forbidden, isFailure, roomPeople, writableCard, type CardScope, type Storage } from './scope'

const checklistNotFound: Failure = { error: 'Ceklis tidak ditemukan.', status: 404 }
const itemNotFound: Failure = { error: 'Item ceklis tidak ditemukan.', status: 404 }
const tooMany: Failure = { error: `Paling banyak ${TASK_LIMITS.checklistItems} item per ceklis.`, status: 409 }

type ChecklistRow = { id: number; card_id: number; name: string }
type ItemRow = { id: number; checklist_id: number; card_id: number; name: string; completed: number; start_at: number | null; due_at: number | null }

/** The card of a checklist, when I may change it. */
function checklistScope(sql: SqlStorage, person: Person, checklistId: number): { checklist: ChecklistRow; scope: CardScope } | Failure {
  const checklist = sql.exec<ChecklistRow>('SELECT id, card_id, name FROM rt_checklists WHERE id = ?', checklistId).toArray()[0]
  if (!checklist) return checklistNotFound
  const scope = writableCard(sql, person, checklist.card_id)
  if (isFailure(scope)) return scope.status === 404 ? checklistNotFound : scope
  return scope.canEdit ? { checklist, scope } : forbidden
}

const itemsIn = (sql: SqlStorage, checklistId: number) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM rt_checklist_items WHERE checklist_id = ?', checklistId).one().n

const touch = (sql: SqlStorage, scope: CardScope, at: number) => {
  recountChecklists(sql, scope.card.id)
  sql.exec('UPDATE rt_cards SET updated_at = ? WHERE id = ?', at, scope.card.id)
  cardChanged(sql, scope)
}

export function createChecklist(storage: Storage, userId: number, cardId: number, name: string, clientId?: string): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const scope = writableCard(storage.sql, person, cardId)
    if (isFailure(scope)) return scope
    if (!scope.canEdit) return forbidden
    const replay = replayCreate(storage.sql, person.id, 'checklist.create', String(cardId), clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = checklistScope(storage.sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id }
    }
    const at = Date.now()
    const id = storage.sql.exec<{ id: number }>('INSERT INTO rt_checklists (card_id, name, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
      cardId, name, positionIn(storage.sql, 'rt_checklists', cardId, null, null), person.id, at, at).one().id
    touch(storage.sql, scope, at)
    logActivity(storage.sql, { roomId: scope.room.id, actorId: person.id, action: 'checklist.create', targetType: 'checklist', targetId: id, item: { type: 'card', id: scope.card.id }, summary: { name, card: scope.card.name } }, at)
    recordCreate(storage.sql, person.id, 'checklist.create', String(cardId), clientId, 'checklist', { id })
    return { id }
  })
}

export function changeChecklist(storage: Storage, userId: number, checklistId: number, change: ChecklistChange | null): Ok | Failure {
  return asPerson(storage, userId, person => {
    const found = checklistScope(storage.sql, person, checklistId)
    if (isFailure(found)) return found
    const { checklist, scope } = found
    const sql = storage.sql
    const at = Date.now()
    if (change === null) {
      sql.exec(`UPDATE rt_files SET deleted_at = ? WHERE target_type = 'checklist_item' AND deleted_at IS NULL
        AND target_id IN (SELECT id FROM rt_checklist_items WHERE checklist_id = ?)`, at, checklistId)
      sql.exec('DELETE FROM rt_checklists WHERE id = ?', checklistId)
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: 'checklist.delete', targetType: 'checklist', targetId: checklistId, item: { type: 'card', id: scope.card.id }, summary: { name: checklist.name, card: scope.card.name } }, at)
    } else {
      if (change.name !== undefined) sql.exec('UPDATE rt_checklists SET name = ?, updated_at = ? WHERE id = ?', change.name, at, checklistId)
      if (change.index !== undefined) sql.exec('UPDATE rt_checklists SET position = ? WHERE id = ?', positionIn(sql, 'rt_checklists', checklist.card_id, checklistId, change.index), checklistId)
    }
    touch(sql, scope, at)
    return { success: true }
  })
}

/** Copies a checklist on the same card, below the original ("Salinan …"); items keep members and dates, not completion. */
export function copyChecklist(storage: Storage, userId: number, checklistId: number, clientId?: string): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const found = checklistScope(storage.sql, person, checklistId)
    if (isFailure(found)) return found
    const { checklist, scope } = found
    const sql = storage.sql
    const destination = `${checklistId}:${checklist.card_id}`
    const replay = replayCreate(sql, person.id, 'checklist.copy', destination, clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = checklistScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id }
    }
    const at = Date.now()
    const index = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM rt_checklists WHERE card_id = ?
      AND position <= (SELECT position FROM rt_checklists WHERE id = ?)`, checklist.card_id, checklistId).one().n
    const id = sql.exec<{ id: number }>('INSERT INTO rt_checklists (card_id, name, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
      checklist.card_id, `Salinan ${checklist.name}`.slice(0, TASK_LIMITS.checklistName), positionIn(sql, 'rt_checklists', checklist.card_id, null, index), person.id, at, at).one().id
    for (const item of sql.exec<ItemRow & { position: number }>('SELECT id, name, start_at, due_at, position FROM rt_checklist_items WHERE checklist_id = ? ORDER BY position', checklistId).toArray()) {
      copyItemRow(sql, item, id, item.position, person.id, at)
    }
    touch(sql, scope, at)
    recordCreate(sql, person.id, 'checklist.copy', destination, clientId, 'checklist', { id })
    return { id }
  })
}

function copyItemRow(sql: SqlStorage, item: Pick<ItemRow, 'id' | 'name' | 'start_at' | 'due_at'>, checklistId: number, position: number, by: number, at: number): number {
  const cardId = sql.exec<{ card_id: number }>('SELECT card_id FROM rt_checklists WHERE id = ?', checklistId).one().card_id
  const id = sql.exec<{ id: number }>(`INSERT INTO rt_checklist_items (checklist_id, card_id, name, start_at, due_at, position, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, checklistId, cardId, item.name, item.start_at, item.due_at, position, by, at, at).one().id
  sql.exec('INSERT INTO rt_checklist_item_members (item_id, user_id) SELECT ?, user_id FROM rt_checklist_item_members WHERE item_id = ?', id, item.id)
  return id
}

// ---- Items ----

export function createItem(storage: Storage, userId: number, checklistId: number, name: string, clientId?: string): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const found = checklistScope(storage.sql, person, checklistId)
    if (isFailure(found)) return found
    const sql = storage.sql
    const replay = replayCreate(sql, person.id, 'item.create', String(checklistId), clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = itemScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id }
    }
    if (itemsIn(sql, checklistId) >= TASK_LIMITS.checklistItems) return tooMany
    const at = Date.now()
    const id = sql.exec<{ id: number }>(`INSERT INTO rt_checklist_items (checklist_id, card_id, name, position, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`, checklistId, found.checklist.card_id, name, positionIn(sql, 'rt_checklist_items', checklistId, null, null), person.id, at, at).one().id
    touch(sql, found.scope, at)
    recordCreate(sql, person.id, 'item.create', String(checklistId), clientId, 'item', { id })
    return { id }
  })
}

/** The item and its card; completing needs edit rights on the card or being a member of the item. */
function itemScope(sql: SqlStorage, person: Person, itemId: number): { item: ItemRow; scope: CardScope; itemMember: boolean } | Failure {
  const item = sql.exec<ItemRow>('SELECT id, checklist_id, card_id, name, completed, start_at, due_at FROM rt_checklist_items WHERE id = ?', itemId).toArray()[0]
  if (!item) return itemNotFound
  const scope = writableCard(sql, person, item.card_id)
  if (isFailure(scope)) return scope.status === 404 ? itemNotFound : scope
  const itemMember = sql.exec('SELECT 1 FROM rt_checklist_item_members WHERE item_id = ? AND user_id = ?', itemId, person.id).toArray().length > 0
  return { item, scope, itemMember }
}

export function changeItem(storage: Storage, userId: number, itemId: number, change: ItemChange): Ok | Failure {
  return asPerson(storage, userId, person => {
    const found = itemScope(storage.sql, person, itemId)
    if (isFailure(found)) return found
    const { item, scope, itemMember } = found
    const onlyCompletion = Object.keys(change).every(key => key === 'completed')
    if (!scope.canEdit && !(onlyCompletion && itemMember)) return forbidden
    const sql = storage.sql
    // Checks first: a returned error does not roll back.
    const startAt = change.startAt === undefined ? item.start_at : change.startAt
    const dueAt = change.dueAt === undefined ? item.due_at : change.dueAt
    if (startAt && dueAt && startAt > dueAt) return { error: 'Tanggal mulai harus sebelum tenggat.', status: 400 }
    const target = change.checklistId ?? item.checklist_id
    if (target !== item.checklist_id) {
      const sameCard = sql.exec('SELECT 1 FROM rt_checklists WHERE id = ? AND card_id = ?', target, item.card_id).toArray().length
      if (!sameCard) return checklistNotFound
      if (itemsIn(sql, target) >= TASK_LIMITS.checklistItems) return tooMany
    }
    const at = Date.now()
    if (change.name !== undefined) sql.exec('UPDATE rt_checklist_items SET name = ? WHERE id = ?', change.name, itemId)
    if (change.completed !== undefined && change.completed !== (item.completed === 1)) {
      sql.exec('UPDATE rt_checklist_items SET completed = ?, completed_at = ?, completed_by = ? WHERE id = ?',
        change.completed ? 1 : 0, change.completed ? at : null, change.completed ? person.id : null, itemId)
      logActivity(sql, { roomId: scope.room.id, actorId: person.id, action: change.completed ? 'checklist.complete' : 'checklist.reopen', targetType: 'card', targetId: item.card_id,
        summary: { name: item.name, card: scope.card.name } }, at)
    }
    if (change.startAt !== undefined) sql.exec('UPDATE rt_checklist_items SET start_at = ?, reminders_sent = reminders_sent & ~3 WHERE id = ?', change.startAt, itemId)
    if (change.dueAt !== undefined) sql.exec('UPDATE rt_checklist_items SET due_at = ?, reminders_sent = reminders_sent & ~28 WHERE id = ?', change.dueAt, itemId)
    if (change.memberIds !== undefined) {
      const before = new Set(sql.exec<{ user_id: number }>('SELECT user_id FROM rt_checklist_item_members WHERE item_id = ?', itemId).toArray().map(row => row.user_id))
      sql.exec('DELETE FROM rt_checklist_item_members WHERE item_id = ?', itemId)
      const members = roomPeople(sql, scope.room.id, change.memberIds)
      for (const id of members) sql.exec('INSERT INTO rt_checklist_item_members (item_id, user_id) VALUES (?, ?)', itemId, id)
      notify(sql, { kind: 'assigned', userIds: members.filter(id => !before.has(id)), actorId: person.id, targetType: 'checklist_item', targetId: itemId, roomId: scope.room.id,
        link: cardLink(scope.room.id, item.card_id), summary: { name: `${change.name ?? item.name} (${scope.card.name})` } }, at)
    }
    if (change.checklistId !== undefined || change.index !== undefined) {
      sql.exec('UPDATE rt_checklist_items SET checklist_id = ?, position = ? WHERE id = ?', target, positionIn(sql, 'rt_checklist_items', target, itemId, change.index ?? null), itemId)
    }
    sql.exec('UPDATE rt_checklist_items SET updated_at = ? WHERE id = ?', at, itemId)
    touch(sql, scope, at)
    return { success: true }
  })
}

export function deleteItem(storage: Storage, userId: number, itemId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const found = itemScope(storage.sql, person, itemId)
    if (isFailure(found)) return found
    if (!found.scope.canEdit) return forbidden
    const at = Date.now()
    storage.sql.exec("UPDATE rt_files SET deleted_at = ? WHERE target_type = 'checklist_item' AND target_id = ? AND deleted_at IS NULL", at, itemId)
    storage.sql.exec('DELETE FROM rt_checklist_items WHERE id = ?', itemId)
    touch(storage.sql, found.scope, at)
    return { success: true }
  })
}

/** Copies an item right below itself. */
export function copyItem(storage: Storage, userId: number, itemId: number, clientId?: string): { id: number } | Failure {
  return asPerson(storage, userId, person => {
    const found = itemScope(storage.sql, person, itemId)
    if (isFailure(found)) return found
    if (!found.scope.canEdit) return forbidden
    const sql = storage.sql
    const { item } = found
    const destination = `${itemId}:${item.checklist_id}`
    const replay = replayCreate(sql, person.id, 'item.copy', destination, clientId)
    if (replay) {
      if (isFailure(replay)) return replay
      const result = itemScope(sql, person, replay.id)
      return isFailure(result) ? result : { id: replay.id }
    }
    if (itemsIn(sql, item.checklist_id) >= TASK_LIMITS.checklistItems) return tooMany
    const at = Date.now()
    const index = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM rt_checklist_items WHERE checklist_id = ?
      AND position <= (SELECT position FROM rt_checklist_items WHERE id = ?)`, item.checklist_id, itemId).one().n
    const id = copyItemRow(sql, item, item.checklist_id, positionIn(sql, 'rt_checklist_items', item.checklist_id, null, index), person.id, at)
    touch(sql, found.scope, at)
    recordCreate(sql, person.id, 'item.copy', destination, clientId, 'item', { id })
    return { id }
  })
}
