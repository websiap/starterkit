// What needs me: my open cards and checklist items across rooms (Tugas Saya, and Beranda's task sources). Each source
// is a query over existing tables, not a feed table (SPEC "Beranda"). Phase 2 adds mentions, announcements, chats.
// Runs inside the Durable Object.
import { CARD_SUMMARY_COLUMNS, cardSummaryOf } from './boards'
import type { Failure } from './contract'
import type { Label, MyWork } from './contract-tasks'
import { asPerson, type Storage } from './scope'

/** Cards in rooms I can see that I am a member of, in lists of type "Biasa", not archived; and my open checklist items. */
export function myWork(storage: Storage, userId: number): MyWork | Failure {
  return asPerson(storage, userId, person => {
    // Being a member of a card (or an item) implies seeing it, as long as I still see its room.
    const visibleRoom = `r.archived_at IS NULL AND (? IN (SELECT user_id FROM rt_room_members WHERE room_id = r.id) OR ? = 1)`
    const admin = person.role === 'owner' || person.role === 'admin' ? 1 : 0
    const cards = storage.sql.exec<Parameters<typeof cardSummaryOf>[0] & { room_name: string; list_name: string; label_json: string }>(`SELECT ${CARD_SUMMARY_COLUMNS},
        r.name AS room_name, l.name AS list_name,
        (SELECT json_group_array(json_object('id', lb.id, 'name', lb.name, 'color', lb.color)) FROM rt_card_labels cl JOIN rt_labels lb ON lb.id = cl.label_id WHERE cl.card_id = c.id) AS label_json
      FROM rt_card_members me JOIN rt_cards c ON c.id = me.card_id JOIN rt_lists l ON l.id = c.list_id JOIN rt_rooms r ON r.id = c.room_id
      WHERE me.user_id = ? AND c.archived_at IS NULL AND l.archived_at IS NULL AND c.complete_type = 'todo' AND ${visibleRoom}
      ORDER BY c.due_at IS NULL, c.due_at, c.id LIMIT 500`, person.id, person.id, admin).toArray()
    const items = storage.sql.exec<{ id: number; card_id: number; card_name: string; room_id: number; room_name: string; name: string; due_at: number | null; start_at: number | null }>(`SELECT i.id,
        i.card_id, c.name AS card_name, r.id AS room_id, r.name AS room_name, i.name, i.due_at, i.start_at
      FROM rt_checklist_item_members me JOIN rt_checklist_items i ON i.id = me.item_id JOIN rt_cards c ON c.id = i.card_id
      JOIN rt_lists l ON l.id = c.list_id JOIN rt_rooms r ON r.id = c.room_id
      WHERE me.user_id = ? AND i.completed = 0 AND c.archived_at IS NULL AND l.archived_at IS NULL AND c.complete_type = 'todo' AND ${visibleRoom}
        AND (c.secret = 0 OR ? = 1 OR EXISTS (SELECT 1 FROM rt_card_members x WHERE x.card_id = c.id AND x.user_id = ?))
      ORDER BY i.due_at IS NULL, i.due_at, i.id LIMIT 500`, person.id, person.id, admin, admin, person.id).toArray()
    return {
      cards: cards.map(row => ({ ...cardSummaryOf(row), roomName: row.room_name, listName: row.list_name, labelList: JSON.parse(row.label_json) as Label[] })),
      items: items.map(row => ({ id: row.id, cardId: row.card_id, cardName: row.card_name, roomId: row.room_id, roomName: row.room_name, name: row.name, dueAt: row.due_at, startAt: row.start_at })),
    }
  })
}
