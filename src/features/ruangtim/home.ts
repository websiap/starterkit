// What needs me: my open cards and checklist items across rooms (Tugas Saya, and Beranda's task sources). Each source
// is a query over existing tables, not a feed table (SPEC "Beranda"). Phase 2 adds mentions, announcements, and chats.
// Runs inside the Durable Object.
import { CARD_SUMMARY_COLUMNS, cardSummaryOf } from './boards'
import { can } from './access'
import { conversationsOf, roomConversationId } from './chat'
import type { Failure, Ok } from './contract'
import type { HomeFeed, HomeMention, ReplyTarget, RoomOverview, TeamCard, WeekPlan } from './contract-comm'
import type { Label, MyWork } from './contract-tasks'
import { notificationLine } from './notifications'
import { changed } from './realtime'
import { postsOf } from './posts'
import { checkinsOf, pendingRounds } from './checkins'
import { nextRoomEvent, todaysEvents } from './events'
import { asPerson, isFailure, roomScope, visibleCardSql, type RoomScope, type Storage } from './scope'
import { addDays, dayKey, dayStart, weekday } from './app/format'
import { timeZoneOf } from './members'
import type { Person } from './person'
import { postLink, targetScope, type TargetType } from './targets'

/** Cards in rooms I can see that I am a member of, in lists of type "Biasa", not archived; and my open checklist items. */
export function myWork(storage: Storage, userId: number): MyWork | Failure {
  return asPerson(storage, userId, person => {
    // Being a member of a card (or an item) implies seeing it, as long as I still see its room.
    const visibleRoom = `r.archived_at IS NULL AND (? IN (SELECT user_id FROM rt_room_members WHERE room_id = r.id) OR ? = 1)`
    const admin = person.role === 'owner' || person.role === 'admin' ? 1 : 0
    const cards = storage.sql.exec<Parameters<typeof cardSummaryOf>[0] & { room_name: string; list_name: string; label_json: string; started: number }>(`SELECT ${CARD_SUMMARY_COLUMNS},
        r.name AS room_name, l.name AS list_name,
        EXISTS (SELECT 1 FROM rt_lists f WHERE f.board_id = l.board_id AND f.archived_at IS NULL AND f.complete_type = 'todo' AND f.position < l.position) AS started,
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
      cards: cards.map(row => ({ ...cardSummaryOf(row), roomName: row.room_name, listName: row.list_name, started: row.started === 1, labelList: JSON.parse(row.label_json) as Label[] })),
      items: items.map(row => ({ id: row.id, cardId: row.card_id, cardName: row.card_name, roomId: row.room_id, roomName: row.room_name, name: row.name, dueAt: row.due_at, startAt: row.start_at })),
    }
  })
}

// ---- Beranda's other sources (phase 2) ----

type MentionRow = { id: number; kind: 'mention' | 'reply'; actor_id: number | null; actor: string | null; target_type: string; target_id: number; link: string; summary: string; created_at: number }

/** Where an inline reply to a notification goes. */
function replyTarget(sql: SqlStorage, type: string, id: number): ReplyTarget | null {
  if (type === 'comment') {
    const comment = sql.exec<{ target_type: 'card' | 'post' | 'doc' | 'event' | 'checkin_answer'; target_id: number; parent_id: number | null; occurrence_at: number | null }>('SELECT target_type, target_id, parent_id, occurrence_at FROM rt_comments WHERE id = ? AND deleted_at IS NULL', id).toArray()[0]
    return comment ? { type: 'comment', targetType: comment.target_type, targetId: comment.target_id, parentId: comment.parent_id ?? id,
      ...(comment.target_type === 'event' ? { occurrenceAt: comment.occurrence_at } : {}) } : null
  }
  if (type === 'message') {
    const message = sql.exec<{ conversation_id: number }>('SELECT conversation_id FROM rt_messages WHERE id = ?', id).toArray()[0]
    return message ? { type: 'message', conversationId: message.conversation_id, messageId: id } : null
  }
  if (type === 'card' || type === 'post' || type === 'doc') return { type: 'comment', targetType: type, targetId: id, parentId: null }
  return null
}

/** Unanswered mentions and replies, unread announcements addressed to me, and chats with unread messages. */
export function homeFeed(storage: Storage, userId: number): HomeFeed | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const mentions: HomeMention[] = []
    for (const row of sql.exec<MentionRow>(`SELECT n.id, n.kind, n.actor_id, m.full_name AS actor, n.target_type, n.target_id, n.link, n.summary, n.created_at
      FROM rt_notifications n LEFT JOIN rt_members m ON m.user_id = n.actor_id
      WHERE n.user_id = ? AND n.read_at IS NULL AND n.kind IN ('mention', 'reply') ORDER BY n.id DESC LIMIT 20`, person.id).toArray()) {
      if (isFailure(targetScope(sql, person, row.target_type as TargetType, row.target_id))) continue
      const summary = JSON.parse(row.summary) as { name: string; text?: string }
      mentions.push({
        notificationId: row.id, kind: row.kind, text: notificationLine(row.kind, row.actor_id === null ? 'Mantan anggota' : row.actor ?? 'Seseorang', summary),
        quote: summary.text ?? '', link: row.link, at: row.created_at, reply: replyTarget(sql, row.target_type, row.target_id),
      })
    }
    const posts = sql.exec<{ id: number; room_id: number; room_name: string; title: string; author: string | null; cheered: number }>(`SELECT p.id, p.room_id, r.name AS room_name, p.title,
        m.full_name AS author, EXISTS (SELECT 1 FROM rt_cheers ch WHERE ch.primary_type = 'post' AND ch.primary_id = p.id AND ch.created_by = ?1 AND ch.content = '👍') AS cheered
      FROM rt_post_recipients pr JOIN rt_posts p ON p.id = pr.post_id JOIN rt_rooms r ON r.id = p.room_id LEFT JOIN rt_members m ON m.user_id = p.created_by
      WHERE pr.user_id = ?1 AND pr.read_at IS NULL AND p.archived_at IS NULL AND r.archived_at IS NULL AND p.closed_at IS NULL AND (p.closes_at IS NULL OR p.closes_at > ?2)
        AND EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = p.room_id AND rm.user_id = ?1)
      ORDER BY p.id DESC LIMIT 20`, person.id, Date.now()).toArray()
    const invites = sql.exec<{ id: number; actor_id: number | null; actor: string | null; target_id: number; link: string; summary: string; created_at: number }>(`SELECT n.id,
        n.actor_id, m.full_name AS actor, n.target_id, n.link, n.summary, n.created_at FROM rt_notifications n LEFT JOIN rt_members m ON m.user_id = n.actor_id
      WHERE n.user_id = ? AND n.read_at IS NULL AND n.kind = 'event' ORDER BY n.id DESC LIMIT 10`, person.id).toArray()
      .filter(row => !isFailure(targetScope(sql, person, 'event', row.target_id)))
    return {
      mentions,
      rounds: pendingRounds(sql, person),
      events: todaysEvents(sql, person),
      invites: invites.map(row => ({
        notificationId: row.id, link: row.link, at: row.created_at,
        text: notificationLine('event', row.actor_id === null ? 'Mantan anggota' : row.actor ?? 'Seseorang', JSON.parse(row.summary) as { name: string; text?: string }),
      })),
      posts: posts.map(post => ({ id: post.id, roomId: post.room_id, roomName: post.room_name, title: post.title, author: post.author, link: postLink(post.room_id, post.id), cheered: post.cheered === 1 })),
      chats: conversationsOf(sql, person).filter(chat => chat.unread > 0),
      teamOverdue: teamOverdue(sql, person),
    }
  })
}

/** "Tandai semua selesai": my notifications and announcements are read. Tasks never change here. */
export function homeDone(storage: Storage, userId: number): Ok | Failure {
  return asPerson(storage, userId, person => {
    const at = Date.now()
    storage.sql.exec('UPDATE rt_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', at, person.id)
    const posts = storage.sql.exec<{ room_id: number; post_id: number }>(`UPDATE rt_post_recipients SET read_at = ? WHERE user_id = ? AND read_at IS NULL
      RETURNING post_id, (SELECT room_id FROM rt_posts WHERE id = post_id) AS room_id`, at, person.id).toArray()
    changed(storage.sql, { t: 'notifications', userId: person.id })
    for (const post of posts) changed(storage.sql, { t: 'room', roomId: post.room_id, what: 'posts', item: { type: 'post', id: post.post_id } })
    return { success: true }
  })
}

/** Ringkasan: the four newest open cards, the last chat message, the latest announcement, the newest documents. */
export function roomOverview(storage: Storage, userId: number, roomId: number): RoomOverview | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    const room = roomScope(sql, person, roomId)
    if (isFailure(room)) return room
    const cardsSql = `FROM rt_cards c JOIN rt_lists l ON l.id = c.list_id WHERE c.room_id = ? AND c.archived_at IS NULL AND l.archived_at IS NULL AND ${visibleCardSql(person)}`
    const cards = sql.exec<{ id: number; name: string; list_name: string; due_at: number | null; complete_type: 'todo' | 'done' | 'blocked' }>(`SELECT c.id, c.name, l.name AS list_name, c.due_at,
      c.complete_type ${cardsSql} ORDER BY c.id DESC LIMIT 4`, roomId, person.id).toArray()
    const openCards = sql.exec<{ n: number }>(`SELECT count(*) AS n ${cardsSql} AND c.complete_type = 'todo'`, roomId, person.id).one().n
    const conversationId = roomConversationId(sql, roomId)
    const last = conversationId === null ? undefined : sql.exec<{ body_text: string; kind: string; full_name: string | null; created_at: number; deleted_at: number | null }>(`SELECT m.body_text, m.kind,
        a.full_name, m.created_at, m.deleted_at FROM rt_messages m LEFT JOIN rt_members a ON a.user_id = m.author_id WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 1`, conversationId).toArray()[0]
    const unreadChat = conversationId === null ? 0 : sql.exec<{ n: number }>(`SELECT count(*) AS n FROM rt_messages WHERE conversation_id = ?1 AND deleted_at IS NULL
      AND (author_id IS NULL OR author_id != ?2) AND id > coalesce((SELECT last_read_message_id FROM rt_reads WHERE conversation_id = ?1 AND user_id = ?2), 0)`, conversationId, person.id).one().n
    const docs = sql.exec<{ type: 'doc' | 'file'; id: number; name: string; updated_at: number }>(`SELECT * FROM (
        SELECT 'doc' AS type, d.id, d.title AS name, d.updated_at FROM rt_docs d WHERE d.room_id = ?2 AND d.archived_at IS NULL AND ${can(person.role, 'secret.seeAll') ? '?1 > 0' : '(d.secret = 0 OR d.created_by = ?1)'}
        UNION ALL SELECT 'file', f.id, f.name, f.updated_at FROM rt_files f WHERE f.room_id = ?2 AND f.target_type IS NULL AND f.deleted_at IS NULL
      ) ORDER BY updated_at DESC LIMIT 3`, person.id, roomId).toArray()
    return {
      cards: cards.map(card => ({ id: card.id, name: card.name, listName: card.list_name, dueAt: card.due_at, completeType: card.complete_type })),
      openCards,
      lastMessage: last ? { authorName: last.full_name, text: last.deleted_at ? 'Pesan dihapus' : last.kind === 'voice' ? '🎙 Pesan suara' : last.body_text || '📎 Berkas', at: last.created_at } : null,
      unreadChat,
      post: postsOf(sql, person, roomId, false, 1)[0] ?? null,
      docs: docs.map(doc => ({ type: doc.type, id: doc.id, name: doc.name, updatedAt: doc.updated_at })),
      nextEvent: nextRoomEvent(sql, person, roomId),
      // The check-in waiting for my answer, or the newest active one.
      checkin: (() => {
        const list = checkinsOf(sql, person, roomId, false)
        return list.find(checkin => checkin.pending) ?? list.find(checkin => !checkin.paused) ?? null
      })(),
    }
  })
}

// ---- A leader's week (phase 4, SPEC "A leader's week") ----

/**
 * The rooms I lead (not HQ, not archived): those I am in where my role there is a leader's; for Super User and
 * Administrator, every room (they see all, as in Laporan Kinerja).
 */
function ledRooms(sql: SqlStorage, person: Person): RoomScope[] {
  if (!can(person.role, 'report.others')) return []
  const all = can(person.role, 'room.seeAll')
  return sql.exec<{ id: number }>(`SELECT r.id FROM rt_rooms r WHERE r.kind != 'hq' AND r.archived_at IS NULL
      AND (?1 = 1 OR EXISTS (SELECT 1 FROM rt_room_members rm WHERE rm.room_id = r.id AND rm.user_id = ?2))
      ORDER BY r.sort, r.name COLLATE NOCASE`, all ? 1 : 0, person.id).toArray()
    .map(row => roomScope(sql, person, row.id))
    .filter((room): room is RoomScope => !isFailure(room) && can(room.role, 'report.others'))
}

/** Overdue open cards of other people in the rooms I lead (mine are already in "tugas terlambat"). */
export function teamOverdue(sql: SqlStorage, person: Person, now = Date.now()): TeamCard[] {
  const rooms = ledRooms(sql, person).map(room => room.id)
  if (!rooms.length) return []
  return sql.exec<{ id: number; name: string; room_id: number; room_name: string; due_at: number; owners: string }>(`SELECT c.id, c.name, c.room_id, r.name AS room_name, c.due_at,
      COALESCE((SELECT json_group_array(m.full_name) FROM rt_card_members cm JOIN rt_members m ON m.user_id = cm.user_id WHERE cm.card_id = c.id HAVING count(*) > 0),
        json_array((SELECT full_name FROM rt_members WHERE user_id = c.created_by))) AS owners
    FROM rt_cards c JOIN rt_rooms r ON r.id = c.room_id JOIN rt_lists l ON l.id = c.list_id
    WHERE c.room_id IN (SELECT value FROM json_each(?2)) AND c.archived_at IS NULL AND l.archived_at IS NULL AND c.complete_type = 'todo' AND c.due_at < ?3
      AND NOT EXISTS (SELECT 1 FROM rt_card_members mine WHERE mine.card_id = c.id AND mine.user_id = ?1)
      AND NOT (c.created_by = ?1 AND NOT EXISTS (SELECT 1 FROM rt_card_members anyone WHERE anyone.card_id = c.id))
      AND ${visibleCardSql(person).replace('?', '?1')}
    ORDER BY c.due_at, c.id LIMIT 50`, person.id, JSON.stringify(rooms), now).toArray()
    .map(row => ({ id: row.id, name: row.name, roomId: row.room_id, roomName: row.room_name, dueAt: row.due_at, owners: (JSON.parse(row.owners) as (string | null)[]).map(name => name ?? 'Mantan anggota') }))
}

/**
 * "Rencana minggu ini": for each room I lead, every other member with their open cards due this week (Monday to
 * Sunday in the company's time zone) and how many of theirs were due before it. A card counts for its members, or its
 * creator when it has none (as in Laporan Kinerja).
 */
export function weekPlan(storage: Storage, userId: number, now = Date.now()): WeekPlan | Failure {
  return asPerson(storage, userId, person => {
    const sql = storage.sql
    if (!can(person.role, 'report.others')) return { error: 'Kamu tidak punya akses untuk ini.', status: 403 }
    const timeZone = timeZoneOf(sql)
    const today = dayKey(now, timeZone)
    const from = addDays(today, -weekday(today))
    const to = addDays(from, 6)
    const start = dayStart(from, timeZone)
    const end = dayStart(addDays(from, 7), timeZone)
    return {
      from, to,
      rooms: ledRooms(sql, person).map(room => {
        const people = sql.exec<{ id: number; full_name: string }>(`SELECT m.user_id AS id, m.full_name FROM rt_room_members rm JOIN rt_members m ON m.user_id = rm.user_id
            JOIN users u ON u.id = m.user_id AND u.active = 1 WHERE rm.room_id = ? AND rm.user_id != ? ORDER BY m.full_name COLLATE NOCASE`, room.id, person.id).toArray()
        const cards = sql.exec<{ owner: number; id: number; name: string; due_at: number }>(`WITH owners(card_id, user_id) AS (
            SELECT cm.card_id, cm.user_id FROM rt_card_members cm JOIN rt_cards x ON x.id = cm.card_id WHERE x.room_id = ?2
            UNION ALL SELECT x.id, x.created_by FROM rt_cards x WHERE x.room_id = ?2 AND x.created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rt_card_members y WHERE y.card_id = x.id))
          SELECT o.user_id AS owner, c.id, c.name, c.due_at FROM owners o JOIN rt_cards c ON c.id = o.card_id JOIN rt_lists l ON l.id = c.list_id
          WHERE c.archived_at IS NULL AND l.archived_at IS NULL AND c.complete_type = 'todo' AND c.due_at < ?3 AND ${visibleCardSql(person).replace('?', '?1')}
          ORDER BY c.due_at, c.id`, person.id, room.id, end).toArray()
        return {
          id: room.id, name: room.name,
          people: people.map(row => {
            const theirs = cards.filter(card => card.owner === row.id)
            return {
              id: row.id, fullName: row.full_name, overdue: theirs.filter(card => card.due_at < start).length,
              week: theirs.filter(card => card.due_at >= start).map(card => ({ id: card.id, name: card.name, dueAt: card.due_at })),
            }
          }),
        }
      }),
    }
  })
}
