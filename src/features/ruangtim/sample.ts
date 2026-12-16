// Sample data (SPEC "Data contoh"): a fictional company the owner can try Ruang Tim with, made in one write inside the
// Durable Object, and removed again in one write. Runs only inside the Durable Object.
//
// The content is the one `bun run seed:demo` used to send over HTTP: "CV Karya Bangun Nusantara", nine colleagues,
// five rooms, cards in every stage, chats, announcements, documents, events, check-ins, recurring cards, and a month of
// history for Laporan. The real owner plays the owner (Rina in the original script). Every step goes through the same
// parser and server function as its API route (`call` below), acting as the person who would do it, so access rules,
// activity, notifications, mentions, the search index, and jobs come from the app itself.
//
// Sample people get `rt_members.sample = 1` and a password hash that never matches (`verifyPassword` refuses a
// malformed hash), so nobody can sign in as them. Files are left out: nothing goes to R2.
import { starterRole } from './access'
import * as boards from './boards'
import * as cards from './cards'
import * as chat from './chat'
import * as checkins from './checkins'
import * as checklists from './checklists'
import * as cheers from './cheers'
import * as comments from './comments'
import { prefsChange, profileInput, type Failure } from './contract'
import { docChange, docInput, folderInput, messageInput, postInput } from './contract-comm'
import { answerInput, checkinInput, eventInput, recurrenceInput } from './contract-schedule'
import {
  cardChange, cardInput, cardMove, checklistName, cheerInput, commentInput, itemChange, labelInput, roomChange, roomInput, roomMemberChange,
} from './contract-tasks'
import { shiftHistory, type BackdateInput } from './dev'
import * as docs from './docs'
import * as events from './events'
import { SINGLETON_JOBS } from './jobs'
import * as members from './members'
import * as posts from './posts'
import { changed } from './realtime'
import { atLocal } from './recurrence'
import * as recurring from './recurring'
import * as rooms from './rooms'
import { addDays, dayKey, weekday } from './app/format'
import { isFailure, type Storage } from './scope'

/** A password hash that never verifies: sample people cannot sign in. */
export const NO_PASSWORD = '!contoh'
/** The word the owner types to remove sample data. */
export const RESET_WORD = 'HAPUS'

const notEmpty: Failure = { error: 'Data contoh hanya untuk ruang kerja yang masih kosong.', status: 409 }
const ownerOnly: Failure = { error: 'Hanya Super User yang bisa mengatur data contoh.', status: 403 }

export const isSampleMode = (sql: SqlStorage) => sql.exec('SELECT 1 FROM rt_members WHERE sample = 1 LIMIT 1').toArray().length > 0
export const isSamplePerson = (sql: SqlStorage, userId: number) =>
  sql.exec('SELECT 1 FROM rt_members WHERE user_id = ? AND sample = 1', userId).toArray().length > 0

const isOwner = (sql: SqlStorage, userId: number) => sql.exec("SELECT 1 FROM rt_members WHERE user_id = ? AND role = 'owner'", userId).toArray().length > 0
const count = (sql: SqlStorage, query: string, ...args: unknown[]) => sql.exec<{ n: number }>(query, ...args).one().n

/** Only the owner, HQ, and nothing made yet: no other person, room, card, or invitation still open. */
function isEmptyWorkspace(sql: SqlStorage, now: number) {
  return count(sql, 'SELECT count(*) AS n FROM rt_members') === 1
    && count(sql, "SELECT count(*) AS n FROM rt_rooms WHERE kind <> 'hq'") === 0
    && count(sql, 'SELECT count(*) AS n FROM rt_cards') === 0
    && count(sql, 'SELECT count(*) AS n FROM rt_invitations WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?', now) === 0
}

// ---- One API call, inside the Durable Object ----

class SampleError extends Error {}

type Body = Record<string, unknown>
// The script reads what the routes answer; their exact types add nothing to a fixed list of steps.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = any

const parsed = <T,>(value: T | Failure): T => {
  if (isFailure(value)) throw new SampleError(value.error)
  return value
}
const done = (value: unknown): Answer => {
  if (isFailure(value)) throw new SampleError(value.error)
  return value
}

/**
 * The routes the script uses, as `(person, method, path, body, at)`: the same parser and server function as the API
 * route, without HTTP. A refused step throws, which rolls the whole seed back.
 */
function caller(storage: Storage) {
  const routes: [string, RegExp, (as: number, ids: number[], body: Body, at: number | null) => unknown][] = [
    ['GET', /^\/rooms\/(\d+)$/, (as, [id]) => rooms.roomFor(storage, as, id!)],
    ['GET', /^\/rooms\/(\d+)\/board$/, (as, [id]) => boards.getBoard(storage, as, id!)],
    ['POST', /^\/rooms$/, (as, _, body) => rooms.createRoom(storage, as, parsed(roomInput(body)))],
    ['PATCH', /^\/rooms\/(\d+)$/, (as, [id], body) => rooms.changeRoom(storage, as, id!, parsed(roomChange(body)))],
    ['PATCH', /^\/rooms\/(\d+)\/members\/(\d+)$/, (as, [id, user], body) => rooms.changeRoomMember(storage, as, id!, user!, parsed(roomMemberChange(body)).role)],
    ['POST', /^\/rooms\/(\d+)\/labels$/, (as, [id], body) => boards.createLabel(storage, as, id!, parsed(labelInput(body)))],
    ['POST', /^\/cards$/, (as, _, body) => cards.createCard(storage, as, parsed(cardInput(body)))],
    ['PATCH', /^\/cards\/(\d+)$/, (as, [id], body) => cards.changeCard(storage, as, id!, parsed(cardChange(body)))],
    ['POST', /^\/cards\/(\d+)\/move$/, (as, [id], body) => cards.moveCard(storage, as, id!, parsed(cardMove(body)))],
    ['POST', /^\/cards\/(\d+)\/seen$/, (as, [id]) => cards.markCardSeen(storage, as, id!)],
    ['POST', /^\/cards\/(\d+)\/checklists$/, (as, [id], body) => checklists.createChecklist(storage, as, id!, parsed(checklistName(body)))],
    ['PUT', /^\/cards\/(\d+)\/recurrence$/, (as, [id], body) => recurring.setRecurrence(storage, as, id!, parsed(recurrenceInput(body)))],
    ['POST', /^\/checklists\/(\d+)\/items$/, (as, [id], body) => checklists.createItem(storage, as, id!, String(body.name))],
    ['PATCH', /^\/checklist-items\/(\d+)$/, (as, [id], body) => checklists.changeItem(storage, as, id!, parsed(itemChange(body)))],
    ['POST', /^\/cheers$/, (as, _, body) => cheers.toggleCheer(storage, as, parsed(cheerInput(body)))],
    ['POST', /^\/conversations$/, (as, _, body) => chat.openDirect(storage, as, Number(body.userId))],
    ['POST', /^\/conversations\/(\d+)\/messages$/, (as, [id], body) => chat.sendMessage(storage, as, id!, parsed(messageInput(body)))],
    ['POST', /^\/conversations\/(\d+)\/read$/, (as, [id], body) => chat.readConversation(storage, as, id!, Number(body.messageId))],
    ['POST', /^\/posts$/, (as, _, body) => posts.createPost(storage, as, parsed(postInput(body)))],
    ['POST', /^\/posts\/(\d+)\/read$/, (as, [id]) => posts.readPost(storage, as, id!)],
    ['POST', /^\/folders$/, (as, _, body) => docs.createFolder(storage, as, parsed(folderInput(body)))],
    ['POST', /^\/docs$/, (as, _, body) => docs.createDoc(storage, as, parsed(docInput(body)))],
    ['PATCH', /^\/docs\/(\d+)$/, (as, [id], body) => docs.changeDoc(storage, as, id!, parsed(docChange(body)))],
    ['POST', /^\/docs\/(\d+)\/seen$/, (as, [id]) => docs.markDocSeen(storage, as, id!)],
    ['POST', /^\/events$/, (as, _, body) => events.createEvent(storage, as, parsed(eventInput(body)))],
    ['POST', /^\/checkins$/, (as, _, body) => checkins.createCheckin(storage, as, parsed(checkinInput(body)))],
    ['POST', /^\/checkin-rounds\/(\d+)\/answers$/, (as, [id], body) => checkins.answerRound(storage, as, id!, parsed(answerInput(body)))],
    ['PATCH', /^\/me\/prefs$/, (as, _, body) => members.updatePrefs(storage, as, parsed(prefsChange(body)))],
    ['PATCH', /^\/me$/, (as, _, body) => members.updateProfile(storage, as, parsed(profileInput(body)))],
  ]
  const COMMENT_TARGETS: Record<string, comments.CommentTarget> = { cards: 'card', posts: 'post', docs: 'doc', events: 'event', 'checkin-answers': 'checkin_answer' }
  return (as: number, path: string, method = 'GET', body: Body = {}, at: number | null = null): Answer => {
    const comment = /^\/(cards|posts|docs|events|checkin-answers)\/(\d+)\/comments$/.exec(path)
    if (comment && method === 'POST') {
      return done(comments.createComment(storage, as, COMMENT_TARGETS[comment[1]!]!, Number(comment[2]), parsed(commentInput(body)), at))
    }
    for (const [verb, pattern, run] of routes) {
      const match = verb === method ? pattern.exec(path) : null
      if (match) return done(run(as, match.slice(1).map(Number), body, at))
    }
    throw new SampleError(`Langkah data contoh tidak dikenal: ${method} ${path}`)
  }
}

// ---- The company ----

type Person = { id: number; name: string }
type RoomRef = { id: number; lists: Record<string, number>; types: Record<string, string>; labels: Record<string, number>; conversationId: number; owner: Person }
type CardSpec = {
  name: string; by: string; members?: string[]; list?: string; labels?: string[]; due?: number[]; start?: number[]; note?: (string | string[])[]
  checklists?: [string, [string, string?, boolean?, number?][]][]; comments?: [string, string, boolean?][]; cheers?: [string, string][]
  workload?: [number, string]; late?: number; since?: number; moved?: number; direct?: boolean; mover?: string; secret?: boolean; now?: boolean; seenBy?: string[]
}
type HistoryEntry = { id: number; spec: CardSpec; types: string[]; ticked: number[]; comments: number[] }

/** [persona name, short name, role]. The owner's line stands for the real owner. */
const PEOPLE = [
  ['Rina Hartono', 'rina', 'owner'],
  ['Ade Kurniawan', 'ade', 'admin'],
  ['Mira Lestari', 'mira', 'manager'],
  ['Fajar Nugroho', 'fajar', 'manager'],
  ['Koko Wijaya', 'koko', 'contributor'],
  ['Sinta Maharani', 'sinta', 'contributor'],
  ['Budi Santoso', 'budi', 'member'],
  ['Dewi Anggraini', 'dewi', 'member'],
  ['Yusuf Hidayat', 'yusuf', 'member'],
  ['Lestari Putri', 'lestari', 'member'],
] as const

export type SampleOptions = {
  /** The hash every sample person gets: `NO_PASSWORD`, or in `bun run dev` the demo password's (seed/demo.mjs). */
  passwordHash?: string
  /** Their email domain. */
  domain?: string
  /** Now; the seed's own clock runs from 10 minutes before it. */
  now?: number
}

export type SampleResult = { people: number; rooms: number; cards: number }

/**
 * Fills an empty workspace with the sample company, as the owner. One transaction: a step that fails leaves nothing.
 *
 * `Date.now()` does not move while a Worker runs synchronous code, and the history step matches activity rows to
 * their item by time and actor (dev.ts). So during the seed `Date.now` is a clock that moves one millisecond per call,
 * starting ten minutes ago, and is put back afterwards.
 */
export function seedSample(storage: Storage, ownerId: number, options: SampleOptions = {}): SampleResult | Failure {
  const sql = storage.sql
  const NOW = options.now ?? Date.now()
  if (!isOwner(sql, ownerId)) return ownerOnly
  if (!isEmptyWorkspace(sql, NOW)) return notEmpty
  const realNow = Date.now
  let tick = NOW - 10 * 60_000
  Date.now = () => tick++
  try {
    return storage.transactionSync(() => build(storage, ownerId, NOW, options.passwordHash ?? NO_PASSWORD, options.domain ?? 'contoh.invalid'))
  } catch (error) {
    if (error instanceof SampleError) return { error: `Data contoh gagal dibuat: ${error.message}`, status: 500 }
    throw error
  } finally {
    Date.now = realNow
  }
}

function build(storage: Storage, ownerId: number, NOW: number, passwordHash: string, domain: string): SampleResult {
  const sql = storage.sql
  const api = caller(storage)
  const timeZone = members.timeZoneOf(sql)
  const today = dayKey(NOW, timeZone)
  const pad = (n: number) => String(n).padStart(2, '0')
  /** `days` from today at `hour`:`minute`, company time. */
  const at = (days: number, hour = 17, minute = 0) => atLocal(addDays(today, days), `${pad(hour)}:${pad(minute)}`, timeZone)
  const weekdayOf = (days: number) => weekday(addDays(today, days))

  // ---- People ----
  const people: Record<string, Person> = {}
  const ownerName = sql.exec<{ full_name: string }>('SELECT full_name FROM rt_members WHERE user_id = ?', ownerId).one().full_name
  const joined = new Date(NOW).toISOString()
  for (const [name, short, role] of PEOPLE) {
    if (role === 'owner') { people[short] = { id: ownerId, name: ownerName }; continue }
    const user = sql.exec<{ id: number }>(`INSERT INTO users (username, email, password_hash, role, must_change_password, active, created_at)
      VALUES (?, ?, ?, ?, 0, 1, ?) RETURNING id`, crypto.randomUUID(), `${short}@${domain}`, passwordHash, starterRole(role), joined).one()
    sql.exec('INSERT INTO rt_members (user_id, full_name, role, joined_at, sample) VALUES (?, ?, ?, ?, 1)', user.id, name, role, NOW)
    rooms.joinRoom(sql, rooms.hqId(sql), user.id, NOW)
    people[short] = { id: user.id, name }
  }
  changed(sql, { t: 'people' })
  const byName: Record<string, Person> = Object.fromEntries(PEOPLE.map(([name, short]) => [name, people[short]!]))
  const p = (short: string) => people[short]!
  const ids = (...shorts: string[]) => shorts.map(short => p(short).id)
  api(p('dewi').id, '/me', 'PATCH', { status: 'Survei lapangan sampai Rabu' })

  // ---- Rich text: `@{Name}` mentions that person ----
  const inline = (text: string) => {
    const parts: Body[] = []
    for (const [index, piece] of text.split(/@\{([^}]+)\}/).entries()) {
      if (index % 2 === 1) {
        const person = byName[piece]
        if (!person) throw new SampleError(`orang tidak dikenal: ${piece}`)
        parts.push({ type: 'mention', attrs: { id: String(person.id), label: person.name } })
      } else if (piece) parts.push({ type: 'text', text: piece })
    }
    return parts.length ? parts : undefined
  }
  const doc = (...paragraphs: (string | string[])[]) => ({
    type: 'doc',
    content: paragraphs.map(text => Array.isArray(text)
      ? { type: 'bulletList', content: text.map(item => ({ type: 'listItem', content: [{ type: 'paragraph', content: inline(item) }] })) }
      : { type: 'paragraph', content: inline(text) }),
  })

  // ---- Rooms and boards ----
  const room = (owner: string, name: string, kind: string, template: string, description: string, memberShorts: string[]): RoomRef => {
    const { id } = api(p(owner).id, '/rooms', 'POST', { name, kind, template, description, memberIds: ids(...memberShorts) })
    const board = api(p(owner).id, `/rooms/${id}/board`)
    const info = api(p(owner).id, `/rooms/${id}`)
    return {
      id, owner: p(owner), labels: {}, conversationId: info.conversationId,
      lists: Object.fromEntries(board.lists.map((list: Answer) => [list.name, list.id])),
      types: Object.fromEntries(board.lists.map((list: Answer) => [list.name, list.completeType])),
    }
  }
  const labels = (target: RoomRef, entries: [string, string][]) => {
    for (const [name, color] of entries) target.labels[name] = api(target.owner.id, `/rooms/${target.id}/labels`, 'POST', { name, color }).id
  }

  const history: HistoryEntry[] = []
  /** A card made in the first list and moved stage by stage to `list`, as in seed/demo.mjs. */
  const card = (target: RoomRef, spec: CardSpec) => {
    const by = p(spec.by)
    const listNames = Object.keys(target.lists)
    const { id } = api(by.id, '/cards', 'POST', { listId: target.lists[listNames[0]!], name: spec.name, memberIds: ids(...(spec.members ?? [])) })
    const change: Body = {}
    if (spec.note) change.description = doc(...spec.note)
    if (spec.start !== undefined) change.startAt = at(...(spec.start as [number, number?, number?]))
    if (spec.due !== undefined) change.dueAt = at(...(spec.due as [number, number?, number?]))
    if (spec.labels) change.labelIds = spec.labels.map(label => target.labels[label])
    if (spec.workload) change.workload = { value: spec.workload[0], unit: spec.workload[1] }
    if (Object.keys(change).length) api(by.id, `/cards/${id}`, 'PATCH', change)
    const ticked: number[] = []
    for (const [name, items] of spec.checklists ?? []) {
      const checklist = api(by.id, `/cards/${id}/checklists`, 'POST', { name })
      for (const [itemName, assignee, isDone, dueDays] of items) {
        const item = api(by.id, `/checklists/${checklist.id}/items`, 'POST', { name: itemName })
        const itemUpdate: Body = {}
        if (assignee) itemUpdate.memberIds = ids(assignee)
        if (dueDays !== undefined) itemUpdate.dueAt = at(dueDays)
        if (Object.keys(itemUpdate).length) api(by.id, `/checklist-items/${item.id}`, 'PATCH', itemUpdate)
        if (isDone) {
          api(assignee ? p(assignee).id : by.id, `/checklist-items/${item.id}`, 'PATCH', { completed: true })
          ticked.push(item.id)
        }
      }
    }
    const mover = p(spec.mover ?? spec.members?.[0] ?? spec.by)
    const targetIndex = listNames.indexOf(spec.list ?? listNames[0]!)
    if (targetIndex < 0) throw new SampleError(`tidak ada list "${spec.list}"`)
    const path = spec.direct ? [targetIndex] : listNames.map((_, index) => index).filter(index => index > 0 && index <= targetIndex)
    for (const index of path) {
      if (index === 0) continue
      api(mover.id, `/cards/${id}/move`, 'POST', { listId: target.lists[listNames[index]!], index: null })
    }
    let last: number | null = null
    const commentIds: number[] = []
    for (const [who, text, reply] of spec.comments ?? []) {
      const created = api(p(who).id, `/cards/${id}/comments`, 'POST', { content: doc(text), parentId: reply ? last : null })
      if (!reply) last = created.id
      commentIds.push(created.id)
    }
    for (const [who, emoji] of spec.cheers ?? []) api(p(who).id, '/cheers', 'POST', { targetType: 'card', targetId: id, content: emoji })
    for (const who of spec.seenBy ?? []) api(p(who).id, `/cards/${id}/seen`, 'POST')
    if (spec.secret) api(by.id, `/cards/${id}`, 'PATCH', { secret: true })
    const types = [listNames[0]!, ...path.filter(index => index > 0).map(index => listNames[index]!)].map(name => target.types[name]!)
    history.push({ id, spec, types, ticked, comments: commentIds })
    return id as number
  }

  // ---- History: the API stamps everything "now"; move it back (dev.ts shiftHistory) ----
  const HOUR = 3_600_000
  const past = (time: number) => Math.min(time, NOW - 2 * 60_000)
  const timesOf = (entry: HistoryEntry) => {
    const { spec, id } = entry
    if (spec.now) return null
    const dueDay = spec.due?.[0]
    const type = entry.types.at(-1)
    const since = spec.since ?? Math.min(dueDay ?? 0, 0) - 5 - (id % 4)
    let moved = spec.moved
    if (moved === undefined) {
      if (type === 'done') moved = (dueDay ?? since + 3) + (spec.late ?? -1)
      else if (type === 'blocked') moved = since + 1
      else moved = since + Math.max(1, Math.round(-since / 2))
    }
    moved = Math.max(since, Math.min(moved, 0))
    const last = past(at(moved, 15, id % 50))
    const created = Math.min(past(at(since, 9, id % 50)), last - (entry.types.length > 1 ? HOUR : 0))
    const steps = entry.types.length
    return Array.from({ length: steps }, (_, index) => steps === 1 ? created : Math.round(created + (last - created) * index / (steps - 1)))
  }
  const shift = (input: BackdateInput) => {
    const result = shiftHistory(sql, input, NOW)
    if (isFailure(result)) throw new SampleError(result.error)
    return result
  }
  const backdateCards = () => {
    const input: Required<Pick<BackdateInput, 'cards' | 'items' | 'comments'>> = { cards: [], items: [], comments: [] }
    for (const entry of history) {
      const times = timesOf(entry)
      if (!times) continue
      input.cards.push({ id: entry.id, at: times })
      const [created, last] = [times[0]!, times.at(-1)!]
      entry.ticked.forEach((item, index) => input.items.push({ id: item, completedAt: Math.round(created + (last - created) * (index + 1) / (entry.ticked.length + 1)) }))
      const end = NOW - 5 * 60_000
      entry.comments.forEach((comment, index) => input.comments.push({ id: comment, createdAt: Math.round(last + (end - last) * (index + 1) / (entry.comments.length + 1)) }))
    }
    shift(input)
  }

  // ---- Chats, announcements ----
  const say = (conversationId: number, lines: [string, string, { reply?: number; cheers?: [string, string][] }?][]) => {
    const sent: number[] = []
    for (const [who, text, extra = {}] of lines) {
      const mentions = (text.match(/@([A-Z][a-z]+ [A-Z][a-z]+)/g) ?? []).map(match => byName[match.slice(1)]?.id).filter(Boolean)
      const replyToId = extra.reply !== undefined ? sent[extra.reply] : null
      const { id } = api(p(who).id, `/conversations/${conversationId}/messages`, 'POST', { text, replyToId, mentions })
      sent.push(id)
      for (const [cheerer, emoji] of extra.cheers ?? []) api(p(cheerer).id, '/cheers', 'POST', { targetType: 'message', targetId: id, content: emoji })
    }
    return sent
  }
  const readAll = (who: string, conversationId: number, messageId: number) => api(p(who).id, `/conversations/${conversationId}/read`, 'POST', { messageId })
  const direct = (a: string, b: string, lines: Parameters<typeof say>[1]) => say(api(p(a).id, '/conversations', 'POST', { userId: p(b).id }).id, lines)
  const post = (by: string, roomId: number, title: string, body: (string | string[])[], extra: Body = {}) =>
    api(p(by).id, '/posts', 'POST', { roomId, title, body: doc(...body), ...extra }).id as number

  const hqId = rooms.hqId(sql)
  const hqRoom = api(ownerId, `/rooms/${hqId}`)

  // Rooms: two teams, two running client projects, one finished project (archived at the end).
  const desain = room('mira', 'Tim Desain', 'team', 'daily', 'Desain interior, gambar kerja, dan visual untuk semua proyek.', ['sinta', 'dewi', 'lestari'])
  const keuangan = room('fajar', 'Keuangan & Pengadaan', 'team', 'approval', 'Pengajuan anggaran, pembelian material, cuti, dan reimburse.', ['ade', 'yusuf', 'koko', 'budi', 'lestari'])
  const sari = room('mira', 'Renovasi Rumah Bu Sari', 'project', 'client', 'Renovasi dapur dan ruang keluarga, Jl. Kenanga 12, Depok. Target serah terima akhir bulan depan.', ['koko', 'budi', 'yusuf', 'sinta'])
  const sinar = room('fajar', 'Kantor PT Sinar Jaya', 'project', 'client', 'Fit-out kantor 240 m² lantai 7, Gedung Graha Mandiri, Jakarta Selatan.', ['koko', 'dewi', 'budi', 'lestari'])
  const kafe = room('mira', 'Kafe Kopi Senja', 'project', 'client', 'Interior kafe 60 kursi di Bintaro. Sudah diserahterimakan.', ['sinta', 'budi'])
  api(p('mira').id, `/rooms/${sari.id}/members/${p('budi').id}`, 'PATCH', { role: 'contributor' }) // Budi leads the site crew here
  for (const short of ['rina', 'mira']) api(p(short).id, '/me/prefs', 'PATCH', { favorite: { roomId: sari.id, on: true } })
  api(p('fajar').id, '/me/prefs', 'PATCH', { favorite: { roomId: sinar.id, on: true } })

  labels(desain, [['Revisi', 'red'], ['Gambar kerja', 'blue'], ['Moodboard', 'purple'], ['Render 3D', 'teal']])
  labels(keuangan, [['Material', 'orange'], ['Reimburse', 'yellow'], ['Vendor', 'blue'], ['Mendesak', 'red']])
  labels(sari, [['Dapur', 'orange'], ['Ruang keluarga', 'green'], ['Listrik', 'yellow'], ['Klien', 'purple'], ['Mendesak', 'red']])
  labels(sinar, [['Partisi', 'blue'], ['MEP', 'yellow'], ['Furnitur', 'green'], ['Klien', 'purple']])
  labels(kafe, [['Bar', 'orange'], ['Area duduk', 'green']])

  // ---- Renovasi Rumah Bu Sari: every stage, some late ----
  card(sari, {
    name: 'Survei & ukur ulang dapur', by: 'mira', members: ['yusuf'], list: 'Selesai', labels: ['Dapur'], due: [-20, 12],
    note: ['Ukur ulang dinding, posisi kran, dan titik listrik. Foto semua sudut.'],
    checklists: [['Survei', [['Ukur dimensi ruangan', 'yusuf', true], ['Foto kondisi eksisting', 'yusuf', true], ['Cek jalur pipa air', 'yusuf', true]]]],
    comments: [['yusuf', 'Sudah selesai. Dinding sisi timur agak miring 2 cm.'], ['mira', 'Oke, nanti @{Sinta Maharani} sesuaikan di gambar kerja.', true]],
    cheers: [['mira', '👍']],
  })
  card(sari, {
    name: 'Gambar kerja kitchen set', by: 'mira', members: ['sinta'], list: 'Selesai', labels: ['Dapur'], due: [-12], workload: [3, 'day'], late: 2,
    note: ['Kitchen set L, HPL putih doff, top table granit hitam. Tinggi meja 85 cm sesuai permintaan Bu Sari.'],
    comments: [['sinta', 'Revisi ke-2 sudah dikirim ke klien dan disetujui.'], ['koko', 'Mantap, langsung saya hitung kebutuhan materialnya.']],
    cheers: [['mira', '🎉'], ['koko', '👏']],
  })
  card(sari, {
    name: 'RAB renovasi dapur & ruang keluarga', by: 'mira', members: ['koko'], list: 'Anggaran & approval', labels: ['Klien', 'Mendesak'], due: [-2, 17],
    note: ['RAB rinci per pekerjaan. Bu Sari minta dua opsi: granit lokal dan granit impor.', ['Opsi A: granit lokal, total ±Rp 86 juta', 'Opsi B: granit impor, total ±Rp 104 juta']],
    checklists: [['RAB', [['Hitung volume pekerjaan', 'koko', true], ['Minta harga 3 vendor granit', 'koko', true], ['Susun opsi A dan B', 'koko', false, -2], ['Kirim ke Bu Sari', 'mira', false, -1]]]],
    comments: [['mira', '@{Koko Wijaya} RAB-nya sudah lewat tenggat, Bu Sari tanya terus. Bisa kirim hari ini?'], ['koko', 'Siap Bu, sore ini saya kirim. Tinggal harga granit impor.', true]],
  })
  card(sari, {
    name: 'Pilih keramik lantai ruang keluarga', by: 'sinta', members: ['sinta'], list: 'Desain & konsep', labels: ['Ruang keluarga', 'Klien'], due: [0, 15],
    note: ['Tiga pilihan keramik 60×60 tone kayu terang. Jadwalkan Bu Sari datang ke showroom.'],
    comments: [['sinta', 'Bu Sari bisa ke showroom hari ini jam 2 siang.']],
  })
  card(sari, {
    name: 'Pesan granit top table', by: 'koko', members: ['koko', 'yusuf'], list: 'Pengadaan', labels: ['Dapur'], due: [3], start: [1, 9],
    checklists: [['Pengadaan', [['Konfirmasi ukuran ke vendor', 'koko', false, 1], ['Bayar DP 50%', 'koko', false, 2]]]],
  })
  card(sari, {
    name: 'Bongkar keramik dapur lama', by: 'budi', members: ['budi', 'yusuf'], list: 'Pelaksanaan lapangan', labels: ['Dapur'], due: [-1, 16], start: [-3, 8],
    note: ['Puing dibuang ke kontainer depan rumah. Jam kerja 08.00–16.00, tidak boleh kerja hari Minggu.'],
    checklists: [['Pekerjaan', [['Pasang pelindung furnitur', 'budi', true], ['Bongkar keramik dinding', 'yusuf', true], ['Bongkar keramik lantai', 'yusuf', false], ['Angkut puing', 'budi', false]]]],
    comments: [['budi', 'Lantai ternyata dua lapis keramik, butuh 1 hari tambahan.'], ['mira', 'Oke, saya kabari Bu Sari. Tolong foto kondisinya.', true]],
  })
  card(sari, {
    name: 'Tarik jalur listrik baru untuk kompor induksi', by: 'mira', members: ['budi'], list: 'Antrean', labels: ['Listrik', 'Dapur'], due: [6],
    note: ['Kompor induksi 2 tungku butuh jalur sendiri 20 A. Koordinasi dengan @{Yusuf Hidayat} untuk MCB.'],
  })
  card(sari, { name: 'Cat ulang ruang keluarga', by: 'mira', members: ['yusuf'], list: 'Antrean', labels: ['Ruang keluarga'], due: [14], workload: [2, 'day'] })
  card(sari, { name: 'Pasang lampu gantung ruang makan', by: 'sinta', list: 'Antrean', due: [18] })
  card(sari, {
    name: 'Serah terima & dokumentasi akhir', by: 'mira', members: ['mira'], list: 'Antrean', labels: ['Klien'], due: [32, 10],
    checklists: [['Serah terima', [['Cek kebersihan', 'budi'], ['Foto after', 'sinta'], ['BAST ditandatangani', 'mira']]]],
  })

  // ---- Kantor PT Sinar Jaya ----
  card(sinar, {
    name: 'Layout final & persetujuan klien', by: 'fajar', members: ['dewi'], list: 'Selesai', labels: ['Klien'], due: [-15],
    comments: [['dewi', 'Layout v3 disetujui Pak Hendra via email.']], cheers: [['fajar', '🎉']],
  })
  card(sinar, {
    name: 'Partisi gypsum ruang meeting', by: 'fajar', members: ['koko', 'budi'], list: 'Pelaksanaan lapangan', labels: ['Partisi'], due: [2], start: [-2, 8],
    checklists: [['Partisi', [['Rangka hollow', 'budi', true], ['Pasang papan gypsum', 'budi', false, 1], ['Compound & amplas', 'budi', false, 2]]]],
  })
  card(sinar, {
    name: 'Koordinasi MEP dengan pengelola gedung', by: 'fajar', members: ['fajar'], list: 'Anggaran & approval', labels: ['MEP'], due: [-3],
    note: ['Pengelola gedung wajib menyetujui gambar MEP sebelum pekerjaan sprinkler dan AC.'],
    comments: [['fajar', 'Sudah dua kali email, belum ada jawaban dari building management.'], ['koko', 'Saya coba telepon Pak Agus besok pagi.', true]],
  })
  card(sinar, { name: 'Pengadaan meja kerja 32 unit', by: 'fajar', members: ['lestari'], list: 'Pengadaan', labels: ['Furnitur'], due: [9], workload: [32, 'point'] })
  card(sinar, { name: 'Render 3D area lobby', by: 'dewi', members: ['dewi'], list: 'Desain & konsep', labels: ['Klien'], due: [0, 17] })
  card(sinar, { name: 'Pasang karpet tile ruang kerja', by: 'fajar', list: 'Antrean', due: [20] })
  card(sinar, {
    name: 'Negosiasi denda keterlambatan', by: 'fajar', members: ['fajar'], list: 'Antrean', labels: ['Klien'], due: [4], secret: true,
    note: ['Hanya untuk Fajar dan Pengelolaan: klien menyinggung klausul denda 0,1%/hari di kontrak.'],
  })

  // ---- Tim Desain ----
  card(desain, { name: 'Moodboard kafe baru di Kemang', by: 'mira', members: ['lestari'], list: 'Dikerjakan', labels: ['Moodboard'], due: [1] })
  card(desain, { name: 'Revisi render kamar tidur Bu Sari', by: 'sinta', members: ['sinta'], list: 'Antrean', labels: ['Revisi', 'Render 3D'], due: [5] })
  card(desain, {
    name: 'Template gambar kerja standar', by: 'mira', members: ['sinta', 'dewi'], list: 'Dikerjakan', labels: ['Gambar kerja'], due: [10],
    checklists: [['Isi template', [['Kop & legenda', 'dewi', true], ['Detail kitchen set', 'sinta', false], ['Detail plafon', 'dewi', false]]]],
  })
  card(desain, { name: 'Portofolio proyek 2026 untuk website', by: 'mira', members: ['lestari'], list: 'Selesai', due: [-5], late: 2 })
  card(desain, { name: 'Coba plugin render baru', by: 'dewi', list: 'Batal', direct: true })

  // ---- Keuangan & Pengadaan: approvals ----
  card(keuangan, { name: 'Reimburse bensin survei Depok – Yusuf', by: 'yusuf', members: ['yusuf'], list: 'Disetujui', labels: ['Reimburse'], due: [-6], mover: 'fajar' })
  card(keuangan, {
    name: 'Pembelian granit Bu Sari Rp 18,4 jt', by: 'koko', members: ['koko'], list: 'Review atasan', labels: ['Material', 'Mendesak'], due: [1], mover: 'fajar',
    comments: [['koko', 'Penawaran 3 vendor sudah saya kumpulkan, saya rekomendasikan CV Batu Indah.'], ['fajar', 'Saya cek dulu, @{Ade Kurniawan} tolong pastikan arus kas minggu ini cukup.', true]],
  })
  card(keuangan, { name: 'Pengajuan alat potong keramik baru', by: 'budi', members: ['budi'], list: 'Pengajuan', labels: ['Material'], due: [7] })
  card(keuangan, { name: 'Cuti Lestari 2–4 Desember', by: 'lestari', members: ['lestari'], list: 'Review HR/Finance', mover: 'fajar' })
  card(keuangan, {
    name: 'Sewa scaffolding 2 bulan', by: 'koko', members: ['koko'], list: 'Ditolak', labels: ['Vendor'], direct: true, mover: 'fajar',
    comments: [['fajar', 'Lebih murah beli bekas, ajukan ulang dengan opsi beli.']],
  })

  // ---- Kafe Kopi Senja: finished ----
  card(kafe, { name: 'Bar counter kayu jati', by: 'mira', members: ['sinta'], list: 'Selesai', labels: ['Bar'], due: [-40] })
  card(kafe, { name: 'Kursi & meja area outdoor', by: 'mira', members: ['budi'], list: 'Selesai', labels: ['Area duduk'], due: [-35] })

  // ---- The past month: finished on time, late, still open, cancelled ----
  // [room, name, member, created (days ago), due (days ago or null), outcome: days after the due date it was finished
  // (negative: early), 'open' (in the second list), or 'batal' (cancelled)]
  const PAST: [RoomRef, string, string, number, number | null, number | 'open' | 'batal'][] = [
    [desain, 'Moodboard rumah Pak Hadi', 'lestari', -33, -27, -1],
    [desain, 'Render ruang tamu Pak Hadi', 'dewi', -31, -24, 2],
    [desain, 'Gambar kerja lemari built-in', 'sinta', -29, -22, -2],
    [desain, 'Revisi denah kafe Kemang', 'sinta', -20, -15, 4],
    [desain, 'Katalog material HPL 2026', 'lestari', -18, -12, 0],
    [desain, 'Render kamar anak Bu Sari', 'dewi', -16, -9, -1],
    [desain, 'Detail plafon drop ceiling', 'dewi', -14, -6, 'open'],
    [desain, 'Presentasi konsep kafe Kemang', 'lestari', -10, -3, 'open'],
    [desain, 'Arsip gambar proyek 2025', 'sinta', -25, null, 'open'],
    [desain, 'Survei referensi lampu gantung', 'dewi', -22, -18, 'batal'],
    [sari, 'Bongkar plafon ruang keluarga', 'budi', -26, -21, 1],
    [sari, 'Pasang rangka kitchen set', 'yusuf', -19, -13, 3],
    [sari, 'Instalasi pipa air bersih dapur', 'yusuf', -24, -17, -1],
    [sari, 'Pengecoran meja beton dapur', 'budi', -15, -10, 5],
    [sari, 'Belanja material minggu kedua', 'koko', -23, -19, 0],
    [sari, 'Cek ulang ukuran jendela', 'koko', -12, -7, 'open'],
    [sinar, 'Bongkar partisi lama lantai 7', 'budi', -34, -28, -2],
    [sinar, 'Pengukuran ulang area kerja', 'dewi', -30, -26, 1],
    [sinar, 'Kurasi sampel karpet', 'lestari', -21, -14, 6],
    [sinar, 'Gambar MEP revisi 1', 'koko', -27, -20, 2],
    [sinar, 'Mock-up meja kerja', 'lestari', -9, -4, 'open'],
    [keuangan, 'Reimburse tol survei Sinar Jaya – Yusuf', 'yusuf', -28, -25, -1],
    [keuangan, 'Pembelian gerinda besar', 'budi', -20, -16, 2],
    [keuangan, 'Kasbon proyek Sinar Jaya', 'koko', -17, -14, -1],
    [keuangan, 'Rekap biaya proyek bulan lalu', 'ade', -32, -26, 1],
  ]
  for (const [target, name, member, since, due, outcome] of PAST) {
    const names = Object.keys(target.lists)
    const list = outcome === 'open' ? names[1] : outcome === 'batal' ? names.find(n => target.types[n] === 'blocked') : names.find(n => target.types[n] === 'done')
    card(target, {
      name, by: target === sinar || target === keuangan ? 'fajar' : 'mira', members: [member], list, since, direct: outcome === 'batal',
      ...(due === null ? {} : { due: [due, 17] }), ...(typeof outcome === 'number' ? { late: outcome } : {}),
      mover: target === keuangan ? 'fajar' : member,
    })
  }
  backdateCards()

  // ---- Chats ----
  const sariChat = say(sari.conversationId, [
    ['mira', 'Pagi tim, hari ini fokus bongkar lantai dapur ya. Bu Sari datang jam 2 lihat keramik.'],
    ['budi', 'Siap Bu. Kontainer puing baru datang jam 10.'],
    ['yusuf', 'Saya bawa bor bobok tambahan, lantainya dua lapis.', { reply: 1 }],
    ['koko', '@Mira Lestari RAB opsi B saya kirim sore ini, tinggal harga granit impor.'],
    ['mira', 'Oke Ko, makasih. Jangan lewat jam 5 ya, Bu Sari mau diskusi malam ini.', { reply: 3, cheers: [['koko', '🙏']] }],
    ['sinta', 'Sampel keramik sudah saya taruh di mobil, 3 pilihan.', { cheers: [['mira', '👍'], ['budi', '👍']] }],
    ['budi', 'Bu, ternyata ada pipa air di bawah keramik lantai dekat jendela. Aman, tidak bocor.'],
  ])
  readAll('mira', sari.conversationId, sariChat.at(-1)!)
  readAll('koko', sari.conversationId, sariChat[4]!)
  const sinarChat = say(sinar.conversationId, [
    ['fajar', 'Tim, building management minta pekerjaan berisik hanya setelah jam 6 sore mulai minggu depan.'],
    ['budi', 'Berarti partisi harus dikebut minggu ini Pak.'],
    ['dewi', 'Render lobby saya selesaikan hari ini, besok pagi bisa presentasi ke Pak Hendra.', { cheers: [['fajar', '💪']] }],
    ['lestari', 'Vendor meja minta konfirmasi warna HPL paling lambat Jumat.'],
  ])
  readAll('fajar', sinar.conversationId, sinarChat.at(-1)!)
  say(desain.conversationId, [
    ['sinta', 'Ada yang punya file blok furnitur terbaru?'],
    ['dewi', 'Nanti saya taruh di Dokumen & File, folder Aset.', { reply: 0, cheers: [['sinta', '🙏']] }],
    ['mira', 'Reminder: review desain mingguan Kamis jam 10.'],
  ])
  const hqChat = say(hqRoom.conversationId, [
    ['rina', 'Selamat pagi semua! Proyek Kafe Kopi Senja sudah serah terima kemarin. Terima kasih tim 🙌', { cheers: [['mira', '🎉'], ['sinta', '🎉'], ['budi', '👏'], ['fajar', '👏']] }],
    ['ade', 'Gaji bulan ini ditransfer tanggal 25 ya.'],
    ['budi', 'Siap Pak, terima kasih.', { reply: 1 }],
  ])
  for (const short of ['ade', 'mira', 'fajar']) readAll(short, hqRoom.conversationId, hqChat.at(-1)!)

  direct('dewi', 'fajar', [
    ['dewi', 'Pak, saya izin datang siang besok, antar anak ke dokter.'],
    ['fajar', 'Iya Dew, nggak apa-apa. Render lobby aman?'],
    ['dewi', 'Aman Pak, malam ini saya selesaikan.'],
  ])
  direct('mira', 'koko', [['mira', 'Ko, Bu Sari agak kecewa RAB telat. Besok kita telepon bareng ya jam 9.']])
  direct('budi', 'yusuf', [['budi', 'Suf, besok bawa gerinda yang besar ya.'], ['yusuf', 'Siap bang.']])
  direct('mira', 'rina', [['mira', 'Bu, RAB Bu Sari terlambat dua hari. Sudah saya minta Koko kirim hari ini.']])

  // ---- Announcements ----
  post('rina', hqRoom.id, 'Libur Natal & Tahun Baru', [
    'Kantor libur tanggal 24–26 Desember dan 31 Desember–1 Januari.',
    'Pekerjaan lapangan yang mendesak dikoordinasikan dengan manajer proyek masing-masing.',
  ], { close: { kind: 'date', at: at(45) } })
  const k3 = post('ade', hqRoom.id, 'Wajib APD di semua lokasi proyek', [
    'Mulai minggu ini helm, sepatu safety, dan rompi wajib dipakai di lokasi. Yang belum punya, ambil di gudang dan catat di buku inventaris.',
    'Penanggung jawab lapangan: @{Budi Santoso}.',
  ])
  for (const short of ['budi', 'yusuf', 'koko', 'mira']) {
    api(p(short).id, `/posts/${k3}/read`, 'POST')
    api(p(short).id, '/cheers', 'POST', { targetType: 'post', targetId: k3, content: '👍' })
  }
  api(p('budi').id, `/posts/${k3}/comments`, 'POST', { content: doc('Stok helm tinggal 4, sudah saya ajukan pembelian 10 lagi.') })
  post('mira', sari.id, 'Jadwal kerja selama renovasi', [
    'Bu Sari minta pekerjaan berisik hanya jam 08.00–16.00, Senin–Sabtu. Tidak ada pekerjaan hari Minggu.',
  ], { close: { kind: 'days', days: 40 } })
  post('fajar', sinar.id, 'Isu: persetujuan MEP dari pengelola gedung', [
    'Pekerjaan sprinkler dan AC tertahan sampai gambar MEP disetujui building management. Target selesai sebelum Jumat.',
  ], { close: { kind: 'days', days: 5 } })
  post('fajar', keuangan.id, 'Batas pengajuan reimburse bulan ini', ['Pengajuan reimburse paling lambat tanggal 20, lengkap dengan foto nota.'],
    { recipientIds: ids('yusuf', 'koko', 'ade') })

  // ---- Documents (no files: nothing goes to R2) ----
  const sop = api(p('ade').id, '/folders', 'POST', { roomId: hqRoom.id, name: 'SOP' }).id
  api(p('ade').id, '/docs', 'POST', { roomId: hqRoom.id, folderId: sop, title: 'SOP Pengadaan Material', body: doc(
    'Berlaku untuk semua pembelian material di atas Rp 2 juta.',
    ['Minta penawaran minimal 3 vendor', 'Ajukan di ruang Keuangan & Pengadaan dengan lampiran penawaran', 'Pembelian setelah disetujui manajer dan finance', 'Simpan nota di Dokumen & File proyek'],
  ) })
  const k3Doc = api(p('ade').id, '/docs', 'POST', { roomId: hqRoom.id, folderId: sop, title: 'Panduan K3 Lapangan', body: doc('APD wajib: helm, sepatu safety, rompi.') }).id
  api(p('ade').id, `/docs/${k3Doc}`, 'PATCH', { body: doc('APD wajib: helm, sepatu safety, rompi.', 'Pekerjaan di ketinggian di atas 2 m wajib memakai full body harness.', 'Kotak P3K ada di setiap lokasi proyek.') })
  for (const short of ['budi', 'yusuf']) api(p(short).id, `/docs/${k3Doc}/seen`, 'POST')
  api(ownerId, '/docs', 'POST', { roomId: hqRoom.id, title: 'Profil perusahaan', body: doc('CV Karya Bangun Nusantara: kontraktor interior dan renovasi untuk rumah tinggal, kantor, dan F&B sejak 2015.') })
  api(p('mira').id, '/folders', 'POST', { roomId: sari.id, name: 'Kontrak & Penawaran' })
  const notulen = api(p('mira').id, '/docs', 'POST', { roomId: sari.id, title: 'Notulen kickoff dengan Bu Sari', body: doc(
    'Hadir: Bu Sari, Mira, Sinta, Koko.',
    ['Dapur: kitchen set L, kompor induksi', 'Ruang keluarga: keramik tone kayu, cat ulang', 'Anggaran maksimal Rp 110 juta', 'Target selesai akhir bulan depan'],
  ) }).id
  api(p('sinta').id, `/docs/${notulen}/comments`, 'POST', { content: doc('Tambahan: Bu Sari ingin lampu gantung di atas meja makan.') })
  api(p('dewi').id, '/folders', 'POST', { roomId: desain.id, name: 'Aset' })
  api(p('fajar').id, '/docs', 'POST', { roomId: sinar.id, title: 'Daftar kontak pengelola gedung', body: doc('Pak Agus (building management), ext. 701.', 'Satpam lobby: ext. 100.') })

  // ---- Jadwal ----
  const nextWeekday = (target: number) => { for (let days = 0; days < 7; days++) if (weekdayOf(days) === target) return days; return 0 }
  const event = (by: string, body: Body) => api(p(by).id, '/events', 'POST', body)
  const monday = nextWeekday(0)
  event('rina', {
    roomId: hqRoom.id, title: 'Briefing Senin pagi', startsAt: at(monday - 7, 8, 30), endsAt: at(monday - 7, 9), repeat: { freq: 'weekly', days: [0], until: null, count: null },
    reminderMinutes: 10, location: 'Ruang rapat lt. 2', notes: doc('Agenda: progres proyek, kendala, rencana minggu ini. Maksimal 30 menit.'),
  })
  const thursday = nextWeekday(3) - 7
  const progress = event('mira', {
    roomId: sari.id, title: 'Rapat progres dengan Bu Sari', startsAt: at(thursday, 10), endsAt: at(thursday, 11),
    repeat: { freq: 'weekly', days: [3], until: null, count: 8 }, reminderMinutes: 30, location: 'https://meet.google.com/abc-defg-hij',
    notes: doc('Bawa sampel material dan update RAB.'),
  }).id
  api(p('mira').id, `/events/${progress}/comments`, 'POST', { content: doc('Rekap: Bu Sari setuju opsi A (granit lokal). Pemasangan kitchen set mundur seminggu.') }, at(thursday, 10))
  api(p('koko').id, `/events/${progress}/comments`, 'POST', { content: doc('Siap, jadwal pengadaan saya sesuaikan.') }, at(thursday, 10))
  event('koko', { roomId: sari.id, title: 'Survei pemasangan granit', startsAt: at(2, 9), endsAt: at(2, 11), participantIds: ids('koko', 'yusuf', 'budi'), reminderMinutes: 60, location: 'Jl. Kenanga 12, Depok' })
  event('fajar', {
    roomId: sinar.id, title: 'Presentasi layout ke PT Sinar Jaya', startsAt: at(0, 14), endsAt: at(0, 15, 30), reminderMinutes: 30, location: 'https://zoom.us/j/1234567890',
    notes: doc('Presentasi layout final dan jadwal fit-out. @{Dewi Anggraini} siapkan render.'),
  })
  event('ade', { roomId: hqRoom.id, title: 'Libur bersama kantor', startsAt: at(10, 0), endsAt: at(11, 0), allDay: true, reminderMinutes: 1440, notes: doc('Kantor tutup. Proyek lapangan menyesuaikan.') })
  event('fajar', { roomId: keuangan.id, title: 'Evaluasi vendor granit', startsAt: at(4, 13), endsAt: at(4, 14), participantIds: ids('fajar', 'ade'), secret: true })

  // ---- Pertanyaan: three weeks of past rounds with answers ----
  const WORKDAYS = [0, 1, 2, 3, 4]
  const daily = api(p('mira').id, '/checkins', 'POST', { roomId: desain.id, question: 'Apa yang kamu kerjakan hari ini?', days: WORKDAYS, time: '09:00' }).id
  const field = api(p('mira').id, '/checkins', 'POST', { roomId: sari.id, question: 'Ada kendala di lapangan hari ini?', days: [0, 1, 2, 3, 4, 5], time: '16:00', recipientIds: ids('koko', 'budi', 'yusuf') }).id
  const pastRounds = (checkinId: number, days: number[], time: [number, number], firstDay: number, answerers: string[], texts: string[]) => {
    const rounds: NonNullable<BackdateInput['rounds']> = []
    for (let day = firstDay; day <= -1; day++) {
      if (!days.includes(weekdayOf(day))) continue
      const opensAt = at(day, ...time)
      const answers = answerers.flatMap((short, index) => (day * 7 + index * 3) % 5 === 0 ? [] // some days someone does not answer
        : [{ userId: p(short).id, text: texts[(-day + index * 4) % texts.length]!, createdAt: opensAt + (15 + index * 40) * 60_000 }])
      rounds.push({ checkinId, opensAt, answers })
    }
    return rounds
  }
  shift({ rounds: [
    ...pastRounds(daily, WORKDAYS, [9, 0], -21, ['sinta', 'dewi', 'lestari'], [
      'Gambar kerja kitchen set, lalu revisi denah sesuai catatan klien.', 'Render 3D ruang keluarga Bu Sari.', 'Moodboard kafe Kemang dan cari referensi lampu.',
      'Detail plafon drop ceiling untuk Sinar Jaya.', 'Rapat review desain, lalu rapikan file gambar kerja.', 'Survei material HPL di showroom.',
      'Revisi render lobby sesuai masukan Pak Hendra.', 'Update template gambar kerja standar.',
    ]),
    ...pastRounds(field, [0, 1, 2, 3, 4, 5], [16, 0], -14, ['koko', 'budi', 'yusuf'], [
      'Aman, tidak ada kendala.', 'Material granit telat datang, pemasangan mundur besok.', 'Hujan deras siang, pekerjaan luar berhenti 2 jam.',
      'Tukang keramik kurang satu orang.', 'Listrik rumah sempat padam, sudah normal lagi.', 'Aman. Bongkar keramik sesuai jadwal.',
    ]),
  ] })
  api(p('fajar').id, '/checkins', 'POST', { roomId: keuangan.id, question: 'Berapa total pengeluaran proyek minggu ini?', days: [4], time: '15:00', recipientIds: ids('ade', 'yusuf') })

  // ---- Ulangi ----
  const kas = card(keuangan, {
    name: 'Rekap kas kecil', by: 'fajar', members: ['yusuf'], labels: ['Reimburse'], now: true, note: ['Cocokkan saldo kas kecil dengan nota minggu ini.'],
    checklists: [['Langkah', [['Kumpulkan nota', 'yusuf'], ['Hitung saldo', 'yusuf'], ['Foto buku kas', 'yusuf']]]],
  })
  const copy = { labels: true, members: true, checklists: true, items: true, itemMembers: true, attachments: false }
  api(p('fajar').id, `/cards/${kas}/recurrence`, 'PUT', { listId: keuangan.lists[Object.keys(keuangan.lists)[0]!], rule: { frequency: 'weekly', days: [4], time: '08:00', start: today, end: null, suffix: 'date', copy } })
  const laporan = card(sari, { name: 'Laporan harian lapangan', by: 'mira', members: ['budi'], now: true, note: ['Foto progres, jumlah tukang, material masuk.'] })
  api(p('mira').id, `/cards/${laporan}/recurrence`, 'PUT', { listId: sari.lists[Object.keys(sari.lists)[0]!], rule: { frequency: 'daily', time: '17:00', start: today, end: null, suffix: 'date', copy } })

  // The finished project goes to the archive.
  api(p('mira').id, `/rooms/${kafe.id}`, 'PATCH', { archived: true })

  return { people: PEOPLE.length, rooms: 6, cards: history.length }
}

// ---- Removing it ----

/**
 * What a reset keeps, per table (everything else is emptied): the owner, HQ with its board and chat, and the jobs the
 * whole company has. A new `rt_` table must be added to one of these lists (sample.test.ts checks).
 */
export const RESET_KEEPS: Record<string, string> = {
  rt_members: 'WHERE sample = 1', // deleted with their users below; the owner stays
  rt_rooms: "WHERE kind <> 'hq'",
  rt_boards: "WHERE room_id NOT IN (SELECT id FROM rt_rooms WHERE kind = 'hq')",
  rt_lists: "WHERE board_id NOT IN (SELECT b.id FROM rt_boards b JOIN rt_rooms r ON r.id = b.room_id WHERE r.kind = 'hq')",
  rt_labels: "WHERE board_id NOT IN (SELECT b.id FROM rt_boards b JOIN rt_rooms r ON r.id = b.room_id WHERE r.kind = 'hq')",
  rt_conversations: "WHERE room_id IS NULL OR room_id NOT IN (SELECT id FROM rt_rooms WHERE kind = 'hq')",
  rt_room_members: "WHERE room_id NOT IN (SELECT id FROM rt_rooms WHERE kind = 'hq') OR user_id NOT IN (SELECT user_id FROM rt_members WHERE role = 'owner')",
  rt_jobs: `WHERE kind NOT IN (${SINGLETON_JOBS.map(kind => `'${kind}'`).join(', ')})`,
  rt_user_prefs: "WHERE user_id NOT IN (SELECT user_id FROM rt_members WHERE role = 'owner')",
  rt_calendar_feeds: "WHERE user_id NOT IN (SELECT user_id FROM rt_members WHERE role = 'owner')",
}
/** Emptied whole. */
export const RESET_CLEARS = [
  'rt_activity', 'rt_card_labels', 'rt_card_members', 'rt_card_moves', 'rt_cards', 'rt_checkin_answers', 'rt_checkin_recipients', 'rt_checkin_rounds',
  'rt_checkins', 'rt_checklist_item_members', 'rt_checklist_items', 'rt_checklists', 'rt_cheers', 'rt_comments', 'rt_doc_versions', 'rt_docs',
  'rt_event_exceptions', 'rt_event_participants', 'rt_events', 'rt_files', 'rt_folders', 'rt_invitations', 'rt_item_access', 'rt_mentions',
  'rt_messages', 'rt_notifications', 'rt_post_recipients', 'rt_posts', 'rt_reads', 'rt_recurrences', 'rt_seen', 'rt_task_creates',
]
/** Kept up by triggers on the tables above. */
export const RESET_DERIVED = ['rt_search']

/**
 * Removes the sample company and everything made while trying it, as the owner: only in sample mode, after typing
 * `HAPUS`. Answers the R2 keys of files uploaded meanwhile, for the route to delete.
 */
export function resetSample(storage: Storage, ownerId: number, confirm: unknown): { fileKeys: string[] } | Failure {
  const sql = storage.sql
  if (!isOwner(sql, ownerId)) return ownerOnly
  if (!isSampleMode(sql)) return { error: 'Tidak ada data contoh untuk dihapus.', status: 409 }
  if (confirm !== RESET_WORD) return { error: `Ketik ${RESET_WORD} untuk menghapus data contoh.`, status: 400 }
  return storage.transactionSync(() => {
    sql.exec('PRAGMA defer_foreign_keys = ON')
    const fileKeys = sql.exec<{ key: string }>('SELECT key FROM rt_files').toArray().map(row => row.key)
    const sampleUsers = sql.exec<{ user_id: number }>('SELECT user_id FROM rt_members WHERE sample = 1').toArray().map(row => row.user_id)
    for (const table of RESET_CLEARS) sql.exec(`DELETE FROM ${table}`)
    for (const [table, where] of Object.entries(RESET_KEEPS)) sql.exec(`DELETE FROM ${table} ${where}`)
    for (const id of sampleUsers) sql.exec('DELETE FROM users WHERE id = ?', id)
    // The owner's settings may point at rooms that are gone.
    const prefs = members.prefsOf(sql, ownerId)
    sql.exec('UPDATE rt_user_prefs SET prefs = ? WHERE user_id = ?', JSON.stringify({ ...prefs, favorites: [], recent: [], lastCreate: null }), ownerId)
    changed(sql, { t: 'people' })
    changed(sql, { t: 'room', roomId: rooms.hqId(sql), what: 'room' })
    return { fileKeys }
  })
}
