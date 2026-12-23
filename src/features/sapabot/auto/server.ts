// Auto replies and menus in the database (SPEC 7.2). Runs inside the Durable Object `Db`.
import { getSetting } from '@/features/settings/read'
import {
  BACK_LABEL, FULL_MESSAGE, GAP_MESSAGE, HOME_LABEL, MAX_ENTRIES, NOT_FOUND_MESSAGE, hasGap, keywordWarnings,
  type AutoKind, type AutoOption, type AutoReply, type AutoReplyInput, type AutoReplyItem, type MatchMode, type OptionAction,
} from './contract'
import { exampleMenu, exampleReplies, NICHE_EXAMPLES } from '../niche-examples'
import { getNichePack } from '../niches'
import { preview, type PreviewInput, type PreviewResult } from './preview'

/** A refused change: the message for staff, and the HTTP status. */
export type Refusal = { error: string; status: 400 | 404 | 409 }
const NOT_FOUND: Refusal = { error: NOT_FOUND_MESSAGE, status: 404 }

type EntryRow = {
  id: number; kind: AutoKind; name: string; body: string; match_mode: MatchMode; keywords_json: string
  is_welcome: number; enabled: number; hits: number; last_hit_at: number | null
}
type OptionRow = {
  id: number; menu_id: number; label: string; action: OptionAction; target_id: number | null; body: string | null; hits: number
}

/** The entries that are switched on, as every message needs them. A query per message would read up to 900 rows. */
const activeCache = new WeakMap<SqlStorage, AutoReply[]>()

/** The entries that are switched on, in checking order. Their `hits` are those of the time they were read. */
export function activeEntries(sql: SqlStorage): AutoReply[] {
  let entries = activeCache.get(sql)
  if (!entries) {
    entries = readEntries(sql).filter(entry => entry.enabled)
    activeCache.set(sql, entries)
  }
  return entries
}

function readEntries(sql: SqlStorage): AutoReply[] {
  const options = new Map<number, AutoOption[]>()
  for (const o of sql.exec<OptionRow>('SELECT id, menu_id, label, action, target_id, body, hits FROM sb_auto_options ORDER BY menu_id, position')) {
    const list = options.get(o.menu_id) ?? []
    options.set(o.menu_id, list)
    list.push({ id: o.id, label: o.label, action: o.action, targetId: o.target_id, body: o.body, hits: o.hits })
  }
  return sql
    .exec<EntryRow>(
      `SELECT id, kind, name, body, match_mode, keywords_json, is_welcome, enabled, hits, last_hit_at
       FROM sb_auto_replies ORDER BY position`,
    )
    .toArray()
    .map(r => ({
      id: r.id, kind: r.kind, name: r.name, body: r.body, matchMode: r.match_mode,
      keywords: JSON.parse(r.keywords_json) as string[], isWelcome: r.is_welcome === 1, enabled: r.enabled === 1,
      options: options.get(r.id) ?? [], hits: r.hits, lastHitAt: r.last_hit_at,
    }))
}

export function listAutoReplies(sql: SqlStorage): AutoReplyItem[] {
  const entries = readEntries(sql)
  return entries.map((entry, index) => ({ ...entry, warnings: keywordWarnings(entry, entries.slice(0, index)) }))
}

const exists = (sql: SqlStorage, id: number) => sql.exec('SELECT 1 FROM sb_auto_replies WHERE id = ?', id).toArray().length > 0

/**
 * Writes a whole reply or menu: a new one at the end of the list (`id` null), or over an old one, which keeps its place
 * and its count. There is one first-message entry, so marking another one takes the mark from the old.
 */
export function saveAutoReply(
  storage: DurableObjectStorage, id: number | null, input: AutoReplyInput, userId: number | null, now = Date.now(),
): { item: AutoReplyItem } | Refusal {
  const { sql } = storage
  if (id !== null && !exists(sql, id)) return NOT_FOUND
  if (input.options.some(o => o.targetId !== null && !exists(sql, o.targetId))) return NOT_FOUND
  if (id === null && sql.exec<{ n: number }>('SELECT count(*) AS n FROM sb_auto_replies').one().n >= MAX_ENTRIES) {
    return { error: FULL_MESSAGE, status: 409 }
  }

  const savedId = storage.transactionSync(() => {
    if (input.isWelcome) sql.exec('UPDATE sb_auto_replies SET is_welcome = 0 WHERE is_welcome = 1 AND id IS NOT ?', id)
    const values = [
      input.kind, input.name, input.body, input.matchMode, JSON.stringify(input.keywords),
      input.isWelcome ? 1 : 0, input.enabled ? 1 : 0, now, userId,
    ]
    if (id !== null) {
      sql.exec(
        `UPDATE sb_auto_replies SET kind = ?, name = ?, body = ?, match_mode = ?, keywords_json = ?, is_welcome = ?, enabled = ?,
           updated_at = ?, updated_by_user_id = ? WHERE id = ?`,
        ...values, id,
      )
      saveOptions(sql, id, input)
      return id
    }
    const created = sql.exec<{ id: number }>(
      `INSERT INTO sb_auto_replies
         (kind, name, body, match_mode, keywords_json, is_welcome, enabled, updated_at, updated_by_user_id, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM sb_auto_replies))
       RETURNING id`,
      ...values,
    ).one().id
    saveOptions(sql, created, input)
    return created
  })
  activeCache.delete(sql)
  return { item: listAutoReplies(sql).find(item => item.id === savedId)! }
}

/** Adds the example of the niche pack: its replies, and the menu that opens them. Only to an empty list, so a second click adds nothing. */
export function addAutoExamples(storage: DurableObjectStorage, userId: number | null): { ok: true } | Refusal {
  const { sql } = storage
  if (sql.exec('SELECT 1 FROM sb_auto_replies LIMIT 1').toArray().length > 0) {
    return { error: 'Contoh hanya bisa dipakai selama belum ada balasan.', status: 409 }
  }
  const example = NICHE_EXAMPLES[getNichePack(getSetting(sql, 'sapabot.niche')).id]
  const save = (input: AutoReplyInput) => {
    const result = saveAutoReply(storage, null, input, userId)
    if ('error' in result) throw new Error(result.error)
    return result.item.id
  }
  storage.transactionSync(() => { save(exampleMenu(example, exampleReplies(example).map(save))) })
  return { ok: true }
}

/**
 * An option keeps its id only while its label and action stay the same: buttons already sent carry the id, and must never
 * do something their label did not say.
 */
function saveOptions(sql: SqlStorage, menuId: number, input: AutoReplyInput): void {
  const old = new Map(
    sql.exec<Pick<OptionRow, 'id' | 'label' | 'action'>>('SELECT id, label, action FROM sb_auto_options WHERE menu_id = ?', menuId)
      .toArray().map(o => [o.id, o]),
  )
  for (const [index, option] of input.options.entries()) {
    const before = option.id === null ? undefined : old.get(option.id)
    if (before && before.label === option.label && before.action === option.action) {
      old.delete(before.id)
      sql.exec('UPDATE sb_auto_options SET position = ?, target_id = ?, body = ? WHERE id = ?', index + 1, option.targetId, option.body, before.id)
    } else {
      sql.exec(
        'INSERT INTO sb_auto_options (menu_id, position, label, action, target_id, body) VALUES (?, ?, ?, ?, ?, ?)',
        menuId, index + 1, option.label, option.action, option.targetId, option.body,
      )
    }
  }
  for (const id of old.keys()) sql.exec('DELETE FROM sb_auto_options WHERE id = ?', id)
}

/** Switches an entry on or off, and leaves its texts as they are now (staff may have an old copy on screen). */
export function setAutoReplyEnabled(sql: SqlStorage, id: number, enabled: boolean, userId: number | null, now = Date.now()): { ok: true } | Refusal {
  const entry = readEntries(sql).find(e => e.id === id)
  if (!entry) return NOT_FOUND
  if (enabled && hasGap(entry)) return { error: GAP_MESSAGE, status: 400 }
  sql.exec('UPDATE sb_auto_replies SET enabled = ?, updated_at = ?, updated_by_user_id = ? WHERE id = ?', enabled ? 1 : 0, now, userId, id)
  activeCache.delete(sql)
  return { ok: true }
}

/** Swaps an entry with its neighbour above (`up`) or below. At the edge nothing changes. */
export function moveAutoReply(storage: DurableObjectStorage, id: number, direction: 'up' | 'down'): { ok: true } | Refusal {
  const { sql } = storage
  type Place = { id: number; position: number }
  const entry = sql.exec<Place>('SELECT id, position FROM sb_auto_replies WHERE id = ?', id).toArray()[0]
  if (!entry) return NOT_FOUND
  const neighbour = sql.exec<Place>(
    direction === 'up'
      ? 'SELECT id, position FROM sb_auto_replies WHERE position < ? ORDER BY position DESC LIMIT 1'
      : 'SELECT id, position FROM sb_auto_replies WHERE position > ? ORDER BY position LIMIT 1',
    entry.position,
  ).toArray()[0]
  if (!neighbour) return { ok: true }
  storage.transactionSync(() => {
    sql.exec('UPDATE sb_auto_replies SET position = ? WHERE id = ?', neighbour.position, entry.id)
    sql.exec('UPDATE sb_auto_replies SET position = ? WHERE id = ?', entry.position, neighbour.id)
  })
  activeCache.delete(sql)
  return { ok: true }
}

/** Refused while an option of another menu opens the entry. */
export function deleteAutoReply(sql: SqlStorage, id: number): { ok: true } | Refusal {
  if (!exists(sql, id)) return NOT_FOUND
  const user = sql.exec<{ name: string }>(
    `SELECT r.name FROM sb_auto_options o JOIN sb_auto_replies r ON r.id = o.menu_id
     WHERE o.target_id = ? AND o.menu_id != ? ORDER BY r.position LIMIT 1`,
    id, id,
  ).toArray()[0]
  if (user) return { error: `Masih dipakai di menu "${user.name}". Hapus pilihannya dulu.`, status: 409 }
  sql.exec('DELETE FROM sb_auto_replies WHERE id = ?', id)
  activeCache.delete(sql)
  return { ok: true }
}

export function previewAutoReply(sql: SqlStorage, input: PreviewInput, hasAi: boolean, now = Date.now()): PreviewResult {
  return preview(input, {
    entries: input.includeOff ? readEntries(sql) : activeEntries(sql),
    escalationKeywords: getSetting(sql, 'sapabot.escalationKeywords').split(','),
    hasAi,
    fallbackMessage: getSetting(sql, 'sapabot.fallbackMessage'),
    now,
  })
}

/** What the refs of messages (`sb_messages.auto_ref`) stand for: names of entries and labels of options. */
export function namesOf(sql: SqlStorage, refs: string[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const ref of new Set(refs)) {
    const [type, id] = ref.split(':')
    const row =
      type === 'reply' || type === 'menu' ? sql.exec<{ name: string }>('SELECT name FROM sb_auto_replies WHERE id = ?', Number(id)).toArray()[0]
      : type === 'option' ? sql.exec<{ name: string }>('SELECT label AS name FROM sb_auto_options WHERE id = ?', Number(id)).toArray()[0]
      : type === 'back' ? { name: BACK_LABEL }
      : type === 'home' ? { name: HOME_LABEL }
      : undefined
    if (row) names.set(ref, row.name)
  }
  return names
}

/** Counts one use of an entry or option, named as in `sb_messages.auto_ref` (`reply:12`, `menu:4`, `option:31`). */
export function countUse(sql: SqlStorage, ref: string, now = Date.now()): void {
  const [type, id] = ref.split(':')
  if (type === 'option') sql.exec('UPDATE sb_auto_options SET hits = hits + 1 WHERE id = ?', Number(id))
  else if (type === 'reply' || type === 'menu') {
    sql.exec('UPDATE sb_auto_replies SET hits = hits + 1, last_hit_at = ? WHERE id = ?', now, Number(id))
  }
}
