// Reminders about open cards and checklist items (SPEC "Notifications"): to their members one day and one hour before
// the start and the due time, and once when they become overdue. Each is sent once (`reminders_sent` bit flags); a date
// change clears its group (cards.ts, checklists.ts). One company-wide job, `due_reminder`, runs at the earliest
// pending reminder. Runs inside the Durable Object.
import { pullJob } from './jobs'
import { notify } from './notifications'
import { cardLink } from './targets'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** `reminders_sent` bits. */
export const REMIND = { startDay: 1, startHour: 2, dueDay: 4, dueHour: 8, overdue: 16 } as const
const ALL_START = REMIND.startDay | REMIND.startHour
const ALL_DUE = REMIND.dueDay | REMIND.dueHour | REMIND.overdue

/** An overdue notice later than this after the due time is noise (the card shows "Terlambat" anyway). */
const OVERDUE_GRACE = DAY

type Dated = { start_at: number | null; due_at: number | null; reminders_sent: number }

/** When each pending reminder of a dated thing is due, with the bits it sets. */
function pendingOf(row: Dated): { at: number; bits: number; text: string | null }[] {
  const sent = row.reminders_sent
  const list: { at: number; bits: number; text: string | null }[] = []
  if (row.start_at !== null) {
    if (!(sent & REMIND.startDay)) list.push({ at: row.start_at - DAY, bits: REMIND.startDay, text: 'dimulai besok' })
    if (!(sent & REMIND.startHour)) list.push({ at: row.start_at - HOUR, bits: ALL_START, text: 'dimulai 1 jam lagi' })
    // Once started, the start reminders are done.
    if ((sent & ALL_START) !== ALL_START) list.push({ at: row.start_at, bits: ALL_START, text: null })
  }
  if (row.due_at !== null) {
    if (!(sent & REMIND.dueDay)) list.push({ at: row.due_at - DAY, bits: REMIND.dueDay, text: 'tenggatnya besok' })
    if (!(sent & REMIND.dueHour)) list.push({ at: row.due_at - HOUR, bits: REMIND.dueDay | REMIND.dueHour, text: 'tenggatnya 1 jam lagi' })
    if (!(sent & REMIND.overdue)) list.push({ at: row.due_at, bits: ALL_DUE, text: 'sudah lewat tenggat' })
  }
  return list
}

/**
 * What to send now: per group (start, due), only the latest due reminder ("1 hour" replaces "1 day" when both are
 * due; a start already past sends nothing). An overdue notice older than a day only marks the flags.
 */
function dueNow(row: Dated, now: number): { bits: number; texts: string[] } {
  let bits = 0
  const texts: string[] = []
  for (const group of [ALL_START, ALL_DUE]) {
    const due = pendingOf(row).filter(reminder => (reminder.bits & group) && reminder.at <= now)
    if (!due.length) continue
    const latest = due.reduce((a, b) => (b.at >= a.at ? b : a))
    bits |= latest.bits
    const stale = latest.bits === ALL_DUE && now - latest.at > OVERDUE_GRACE
    if (latest.text && !stale) texts.push(latest.text)
  }
  return { bits, texts }
}

const OPEN_CARDS = `FROM rt_cards c JOIN rt_rooms r ON r.id = c.room_id JOIN rt_lists l ON l.id = c.list_id
  WHERE c.archived_at IS NULL AND l.archived_at IS NULL AND r.archived_at IS NULL AND c.complete_type = 'todo'
    AND (c.start_at IS NOT NULL OR c.due_at IS NOT NULL) AND c.reminders_sent != 31`

const OPEN_ITEMS = `FROM rt_checklist_items i JOIN rt_cards c ON c.id = i.card_id JOIN rt_rooms r ON r.id = c.room_id JOIN rt_lists l ON l.id = c.list_id
  WHERE i.completed = 0 AND c.archived_at IS NULL AND l.archived_at IS NULL AND r.archived_at IS NULL AND c.complete_type = 'todo'
    AND (i.start_at IS NOT NULL OR i.due_at IS NOT NULL) AND i.reminders_sent != 31`

type CardRow = Dated & { id: number; room_id: number; name: string }
type ItemRow = Dated & { id: number; card_id: number; room_id: number; name: string }

const cardRows = (sql: SqlStorage) => sql.exec<CardRow>(`SELECT c.id, c.room_id, c.name, c.start_at, c.due_at, c.reminders_sent ${OPEN_CARDS}`).toArray()
const itemRows = (sql: SqlStorage) => sql.exec<ItemRow>(`SELECT i.id, i.card_id, c.room_id, i.name, i.start_at, i.due_at, i.reminders_sent ${OPEN_ITEMS}`).toArray()

/** The earliest pending reminder of any open card or item (in the past when one is overdue for sending), or null. */
export function nextDueReminder(sql: SqlStorage): number | null {
  let next: number | null = null
  for (const row of [...cardRows(sql), ...itemRows(sql)]) {
    for (const reminder of pendingOf(row)) if (next === null || reminder.at < next) next = reminder.at
  }
  return next
}

/** After cards or items changed dates: makes sure the reminder job runs by the earliest pending reminder. */
export function refreshDueReminders(sql: SqlStorage) {
  const next = nextDueReminder(sql)
  if (next !== null) pullJob(sql, 'due_reminder', 0, next)
}

/** The `due_reminder` job: sends what is due and answers the next run. */
export function runDueReminders(sql: SqlStorage, now: number): number | null {
  for (const card of cardRows(sql)) {
    const { bits, texts } = dueNow(card, now)
    if (!bits) continue
    sql.exec('UPDATE rt_cards SET reminders_sent = reminders_sent | ? WHERE id = ?', bits, card.id)
    const members = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_card_members WHERE card_id = ?', card.id).toArray().map(row => row.user_id)
    for (const text of texts) {
      notify(sql, { kind: 'due', userIds: members, actorId: null, targetType: 'card', targetId: card.id, roomId: card.room_id, link: cardLink(card.room_id, card.id), summary: { name: card.name, text } }, now)
    }
  }
  for (const item of itemRows(sql)) {
    const { bits, texts } = dueNow(item, now)
    if (!bits) continue
    sql.exec('UPDATE rt_checklist_items SET reminders_sent = reminders_sent | ? WHERE id = ?', bits, item.id)
    const members = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_checklist_item_members WHERE item_id = ?', item.id).toArray().map(row => row.user_id)
    for (const text of texts) {
      notify(sql, { kind: 'due', userIds: members, actorId: null, targetType: 'checklist_item', targetId: item.id, roomId: item.room_id, link: cardLink(item.room_id, item.card_id), summary: { name: item.name, text } }, now)
    }
  }
  return nextDueReminder(sql)
}
