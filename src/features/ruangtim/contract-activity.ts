// Aktivitas (phase 4): the feed's features, its query, and the sentence for each kind of activity row. Shared by the
// route, the server, and the browser. Pure.
import { addDays } from './app/format'
import { ROLE_LABELS, isOverrideRole } from './access'
import type { Failure } from './contract'
import { positiveId } from './contract'
import { dayValue } from './recurrence'

export const ACTIVITY_LIMITS = {
  /** Lines per page. */
  page: 50,
  /** Rows read per page at most before access checks. */
  scan: 2000,
  /** Kept this many days by default (setting `ruangtim.activityDays`). */
  days: 365,
} as const

/** The feature filter: which actions belong to it (by prefix). */
export const ACTIVITY_FEATURES = {
  tasks: { label: 'Tugas', prefixes: ['card.', 'list.', 'label.', 'checklist.', 'board.'] },
  comments: { label: 'Komentar', prefixes: ['comment.'] },
  posts: { label: 'Pengumuman', prefixes: ['post.'] },
  docs: { label: 'Dokumen & File', prefixes: ['doc.', 'folder.', 'file.'] },
  events: { label: 'Jadwal', prefixes: ['event.'] },
  checkins: { label: 'Pertanyaan', prefixes: ['checkin.'] },
  rooms: { label: 'Ruang & anggota', prefixes: ['room.'] },
} as const satisfies Record<string, { label: string; prefixes: readonly string[] }>
export type ActivityFeature = keyof typeof ACTIVITY_FEATURES

export type ActivityQuery = {
  from: string | null
  to: string | null
  feature: ActivityFeature | null
  roomId: number | null
  actorId: number | null
  /** Rows before this one, by time then id (the next page): from `next`. */
  before: { at: number; id: number } | null
}

/** `?from=&to=` (days, both or neither), `feature=`, `room=`, `person=`, `before=`. */
export function parseActivityQuery(query: (name: string) => string | undefined): ActivityQuery | Failure {
  const bad = (error: string): Failure => ({ error, status: 400 })
  const fromRaw = query('from')
  const toRaw = query('to')
  const from = fromRaw ? dayValue(fromRaw) : null
  const to = toRaw ? dayValue(toRaw) : null
  if ((fromRaw && !from) || (toRaw && !to) || (from && to && to < from) || (!from !== !to)) return bad('Periode tidak valid.')
  if (from && to && addDays(from, 366) < to) return bad('Periode paling panjang 366 hari.')
  const featureRaw = query('feature')
  if (featureRaw && !(featureRaw in ACTIVITY_FEATURES)) return bad('Fitur tidak valid.')
  const id = (name: string) => {
    const raw = query(name)
    if (!raw) return null
    return positiveId(raw) ?? undefined
  }
  const roomId = id('room')
  const actorId = id('person')
  const cursor = query('before')
  const match = cursor ? /^(\d{1,15})-(\d{1,15})$/.exec(cursor) : null
  if (roomId === undefined || actorId === undefined || (cursor && !match)) return bad('Filter tidak valid.')
  const before = match ? { at: Number(match[1]), id: Number(match[2]) } : null
  return { from, to, feature: (featureRaw as ActivityFeature) || null, roomId, actorId, before }
}

/** One line of the feed: `{actor} {verb} {object} {rest}`; `object` links to the item when it can be opened. */
export type ActivityLine = {
  id: number
  at: number
  actor: { id: number; name: string } | null
  room: { id: number; name: string } | null
  action: string
  verb: string
  object: string | null
  rest: string
  link: string | null
}

/** `next`: the `before` of the next page, or null at the end. */
export type ActivityPage = { lines: ActivityLine[]; next: string | null }

export type ActivityOptions = { people: { id: number; name: string }[]; rooms: { id: number; name: string; archived: boolean }[] }

type Summary = Record<string, unknown>
export type Sentence = { verb: string; object: string | null; rest: string }

const text = (value: unknown) => typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
const quoted = (value: unknown) => `“${text(value)}”`

/**
 * The sentence of an activity row, from its action and the names its summary kept (so it reads well after renames and
 * deletions). `person(id)` names someone mentioned by id (room membership).
 */
export function describeActivity(action: string, summary: Summary, person: (id: number) => string): Sentence {
  const name = text(summary.name) || null
  const say = (verb: string, rest = '', object: string | null = name): Sentence => ({ verb, object, rest })
  const who = typeof summary.userId === 'number' ? person(summary.userId) : 'seseorang'
  switch (action) {
    case 'card.create': return say('membuat tugas', summary.list ? `di ${text(summary.list)}` : '')
    case 'card.rename': return say(`mengganti nama tugas ${quoted(summary.from)} menjadi`)
    case 'card.members': return say('mengubah anggota tugas')
    case 'card.secret': return say('merahasiakan tugas')
    case 'card.public': return say('membuka tugas', 'untuk semua anggota ruang')
    case 'card.description': return say('mengubah catatan tugas')
    case 'card.start': return say(summary.at === null ? 'menghapus tanggal mulai tugas' : 'mengubah tanggal mulai tugas')
    case 'card.due': return say(summary.at === null ? 'menghapus tenggat tugas' : 'mengubah tenggat tugas')
    case 'card.labels': return say('mengubah label tugas')
    case 'card.archive': return say('mengarsipkan tugas')
    case 'card.restore': return say('memulihkan tugas')
    case 'card.move': return say('memindahkan', summary.from ? `dari ${text(summary.from)} ke ${text(summary.to)}` : `ke ${text(summary.to)}`)
    case 'card.moveOut': return say('memindahkan', `ke ruang lain (list ${text(summary.to)})`)
    case 'card.moveIn': return say('memindahkan', `ke ruang ini dari ${text(summary.from)}`)
    case 'card.copy': return say(`menyalin ${quoted(summary.from)} menjadi`)
    case 'card.repeat': return say('mengatur pengulangan tugas')
    case 'card.repeat.stop': return say('menghentikan pengulangan tugas')
    case 'card.repeat.run': return say('mendapat tugas berulang', summary.from ? `dari ${quoted(summary.from)}` : '')
    case 'board.template': return say('memakai templat papan', '', text(summary.template) || null)
    case 'list.create': return say('membuat list')
    case 'list.rename': return say(`mengganti nama list ${quoted(summary.from)} menjadi`, '', text(summary.to) || null)
    case 'list.type': return say('mengubah jenis list', `dari ${text(summary.from)} ke ${text(summary.to)}`)
    case 'list.archive': return say('mengarsipkan list')
    case 'list.restore': return say('memulihkan list')
    case 'list.archiveCards': return say(`mengarsipkan ${text(summary.count)} tugas di list`)
    case 'label.create': return say('membuat label')
    case 'label.delete': return say('menghapus label')
    case 'checklist.create': return say('menambah ceklis', summary.card ? `di ${quoted(summary.card)}` : '')
    case 'checklist.delete': return say('menghapus ceklis', summary.card ? `dari ${quoted(summary.card)}` : '')
    case 'checklist.complete': return say('mencentang', summary.card ? `di ${quoted(summary.card)}` : '')
    case 'checklist.reopen': return say('membatalkan centang', summary.card ? `di ${quoted(summary.card)}` : '')
    case 'comment.create': return say('mengomentari', summary.text ? `: “${text(summary.text)}”` : '')
    case 'comment.reply': return say('membalas komentar di', summary.text ? `: “${text(summary.text)}”` : '')
    case 'comment.delete': return say('menghapus komentar di')
    case 'post.create': return say('membuat pengumuman')
    case 'post.update': return say('mengubah pengumuman')
    case 'post.close': return say('menutup pengumuman')
    case 'post.reopen': return say('membuka lagi pengumuman')
    case 'post.recipients': return say('mengubah penerima pengumuman')
    case 'post.secret': return say('merahasiakan pengumuman')
    case 'post.public': return say('membuka pengumuman', 'untuk semua anggota ruang')
    case 'post.archive': return say('mengarsipkan pengumuman')
    case 'post.restore': return say('memulihkan pengumuman')
    case 'doc.create': return say('membuat dokumen')
    case 'doc.update': return say('mengubah dokumen')
    case 'doc.move': return say('memindahkan dokumen')
    case 'doc.secret': return say('merahasiakan dokumen')
    case 'doc.public': return say('membuka dokumen', 'untuk semua anggota ruang')
    case 'doc.archive': return say('mengarsipkan dokumen')
    case 'doc.restore': return say('memulihkan dokumen')
    case 'folder.create': return say('membuat folder')
    case 'folder.update': return say('mengubah folder')
    case 'folder.archive': return say('mengarsipkan folder')
    case 'folder.restore': return say('memulihkan folder')
    case 'file.upload': {
      const place = ['card', 'checklist_item', 'post', 'doc', 'event', 'checkin_answer', 'comment', 'folder', 'room'].map(key => summary[key]).find(value => typeof value === 'string' && value)
      return say('mengunggah', place ? `ke ${quoted(place)}` : '')
    }
    case 'file.delete': return say('menghapus berkas')
    case 'event.create': return say('membuat jadwal')
    case 'event.update': return say('mengubah jadwal')
    case 'event.participants': return say('mengubah peserta jadwal')
    case 'event.secret': return say('merahasiakan jadwal')
    case 'event.public': return say('membuka jadwal', 'untuk semua anggota ruang')
    case 'event.cancel': return say('membatalkan satu kali jadwal')
    case 'event.uncancel': return say('mengadakan lagi satu kali jadwal')
    case 'event.archive': return say('mengarsipkan jadwal')
    case 'event.restore': return say('memulihkan jadwal')
    case 'checkin.create': return say('membuat pertanyaan rutin')
    case 'checkin.update': return say('mengubah pertanyaan rutin')
    case 'checkin.recipients': return say('mengubah penerima pertanyaan rutin')
    case 'checkin.secret': return say('merahasiakan pertanyaan rutin')
    case 'checkin.public': return say('membuka pertanyaan rutin', 'untuk semua anggota ruang')
    case 'checkin.pause': return say('menjeda pertanyaan rutin')
    case 'checkin.resume': return say('melanjutkan pertanyaan rutin')
    case 'checkin.archive': return say('mengarsipkan pertanyaan rutin')
    case 'checkin.restore': return say('memulihkan pertanyaan rutin')
    case 'checkin.answer': return say('menjawab', summary.text ? `: “${text(summary.text)}”` : '')
    case 'room.create': return say('membuat ruang')
    case 'room.update': return say('mengubah pengaturan ruang')
    case 'room.archive': return say('mengarsipkan ruang')
    case 'room.restore': return say('memulihkan ruang')
    case 'room.member.add': return say(`menambahkan ${who} ke ruang ini`, '', null)
    case 'room.member.remove': return say(`mengeluarkan ${who} dari ruang ini`, '', null)
    case 'room.member.leave': return say('keluar dari ruang ini', '', null)
    case 'room.member.role': return say(`mengubah peran ${who} di ruang ini menjadi ${isOverrideRole(summary.role) ? ROLE_LABELS[summary.role] : 'sesuai peran perusahaan'}`, '', null)
    case 'card.access': case 'post.access': case 'event.access': case 'checkin.access': case 'doc.access': {
      const noun = { card: 'tugas', post: 'pengumuman', event: 'jadwal', checkin: 'pertanyaan rutin', doc: 'dokumen' }[action.split('.')[0] as 'card']
      return say(`mengubah akses ${who} di ${noun}`, isOverrideRole(summary.role) ? `menjadi ${ROLE_LABELS[summary.role]}` : 'kembali ke peran ruang')
    }
    default: return say(action)
  }
}
