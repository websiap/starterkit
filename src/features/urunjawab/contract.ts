// Types, limits, and input checks of the community (docs/urunjawab/SPEC.md). Shared by the Worker, the Durable Object,
// and the browser: no React, Hono, or database imports.

export const LIMITS = {
  title: [15, 150], body: [20, 20_000], comment: [2, 600], tags: [1, 5], tagName: [2, 35], tagDescription: 500,
  bio: 300, reason: [5, 300], reportNote: 300,
  /** Posts of an account that is not approved yet, waiting at the same time. */
  waiting: 3,
  mentions: 5, notifications: 100, page: 20, similar: 5,
} as const

/** Actions per account in 24 hours (SPEC section 9). */
export const DAILY = { question: 10, answer: 30, comment: 60, vote: 100, report: 20 } as const
export type DailyAction = keyof typeof DAILY

/** Reputation (SPEC section 8). */
export const POINTS = { questionUp: 5, answerUp: 10, down: -2, accepted: 15 } as const
export const LEVELS = ['Warga', 'Aktif', 'Tepercaya', 'Penjaga'] as const
export const LEVEL_RIGHTS = [
  'Bertanya, menjawab, berkomentar, memberi suara naik, dan melaporkan',
  'Memberi suara turun dan membuat tag',
  'Menyunting tulisan orang lain',
  'Menutup dan membuka pertanyaan',
] as const

export type PostKind = 'question' | 'answer'
export type PostStatus = 'pending' | 'published' | 'rejected' | 'deleted'
export const CLOSE_REASONS = { duplicate: 'Duplikat pertanyaan lain', off_topic: 'Di luar topik komunitas', unclear: 'Belum cukup jelas' } as const
export type CloseReason = keyof typeof CLOSE_REASONS
export const REPORT_REASONS = { spam: 'Spam atau promosi', abusive: 'Kasar atau menyerang', not_answer: 'Bukan jawaban', duplicate: 'Duplikat', other: 'Lainnya' } as const
export type ReportReason = keyof typeof REPORT_REASONS
export type NotificationKind = 'answer' | 'comment' | 'mention' | 'accepted' | 'edited' | 'approved' | 'rejected'
export const SORTS = { terbaru: 'Terbaru', ramai: 'Ramai', belum: 'Belum terjawab' } as const
export type Sort = keyof typeof SORTS

export const MESSAGES = {
  missing: 'Tulisan tidak ditemukan.',
  commentMissing: 'Komentar tidak ditemukan.',
  title: 'Judul harus 15–150 karakter.',
  question: 'Isi pertanyaan harus 20–20.000 karakter.',
  answer: 'Jawaban harus 20–20.000 karakter.',
  comment: 'Komentar harus 2–600 karakter.',
  tags: 'Pilih 1 sampai 5 tag.',
  tagName: 'Nama tag harus 2–35 karakter.',
  closed: 'Pertanyaan ini sudah ditutup.',
  approval: 'Kamu bisa berkomentar dan memberi suara setelah tulisan pertamamu disetujui.',
  answered: 'Kamu sudah menjawab pertanyaan ini. Sunting jawabanmu yang ada.',
  stale: 'Tulisan ini sudah diubah orang lain. Muat ulang lalu coba lagi.',
  waiting: 'Tunggu tulisanmu yang lain ditinjau dulu.',
  daily: 'Batas harian tercapai. Coba lagi besok.',
  turnstile: 'Verifikasi gagal. Coba lagi.',
  pending: 'Tulisanmu menunggu ditinjau moderator.',
} as const

/** What a moderator reads after restoring a post: it is again what it was before the deletion. */
export const RESTORED: Record<Exclude<PostStatus, 'deleted'>, string> = {
  published: 'Tulisan dipulihkan dan tayang lagi.',
  pending: 'Tulisan dipulihkan ke antrean. Tinjau dulu sebelum tayang.',
  rejected: 'Tulisan dipulihkan dan tetap ditolak, seperti sebelum dihapus.',
}

/** What the login settings still lack before members sign up as meant: with Google, and only so (SPEC, section 12). */
export function signupTodo({ google, signup, googleOnly }: LoginState): string | null {
  if (!google) return signup ? 'Login Google belum aktif, dan orang bisa mendaftar dengan kata sandi. Anggota seharusnya mendaftar dengan Google saja.' : 'Login Google belum aktif, jadi anggota belum bisa mendaftar.'
  if (!signup) return 'Pendaftaran publik belum dibuka, jadi anggota baru belum bisa mendaftar dengan Google.'
  return googleOnly ? null : 'Orang masih bisa mendaftar dengan kata sandi. Ubah Mode login ke "Google-only untuk pengguna".'
}

/** A refusal: the message for the person and the HTTP status of the route's answer. */
export type Fail = { error: string; status: 400 | 403 | 404 | 409 | 429 }
export const fail = (error: string, status: Fail['status'] = 400): Fail => ({ error, status })
export const isFail = (value: unknown): value is Fail => typeof value === 'object' && value !== null && 'error' in value && 'status' in value && typeof (value as Fail).error === 'string'
export const missing = fail(MESSAGES.missing, 404)

/** What a person may do; `null` for a visitor. Decided in the Durable Object (viewer.ts). */
export type Rights = { approved: boolean; downvote: boolean; createTag: boolean; editOthers: boolean; close: boolean; moderate: boolean }
/** An author as others see them. Never the starter username or the email: a Google username gives the address away. */
export type Person = { handle: string; name: string; avatar: string; points: number | null }
export type TagRef = { slug: string; name: string }
export type Tag = TagRef & { id: number; description: string; question_count: number }

export type QuestionSummary = {
  id: number; title: string; slug: string; excerpt: string; tags: TagRef[]; vote_count: number; answer_count: number
  accepted: boolean; closed: boolean; author: Person | null; created_at: string
}
export type QuestionList = { items: QuestionSummary[]; next: string | null }

export type CommentView = { id: number; body: string; author: Person | null; created_at: string; mine: boolean }
export type PostView = {
  id: number; kind: PostKind; status: PostStatus; reject_reason: string; body: string; vote_count: number; my_vote: -1 | 0 | 1
  created_at: string; edited: boolean; author: Person | null; mine: boolean; comments: CommentView[]; erased: Erased | null
  can: { edit: boolean; remove: boolean; history: boolean }
}
export type QuestionRef = { id: number; title: string; slug: string }
export type QuestionPage = {
  question: PostView & QuestionRef & { tags: TagRef[]; answer_count: number; accepted_answer_id: number | null; closed_reason: CloseReason | null; duplicate_of: QuestionRef | null }
  answers: PostView[]; page: number; pages: number
  /** The viewer's own published or waiting answer, which stands in for the answer form. */
  own_answer: number | null
  /** Mentioned handles that exist, so only those become links. */
  mentions: string[]
  rights: Rights | null
}
/** A post as its editor loads it. `updated_at` goes back with the save (409 when someone else saved meanwhile). */
export type EditablePost = { id: number; kind: PostKind; title: string; body: string; tags: string[]; updated_at: string; mine: boolean; question: QuestionRef }
export type PostListItem = { id: number; kind: PostKind; status: PostStatus; reject_reason: string; excerpt: string; vote_count: number; accepted: boolean; created_at: string; question: QuestionRef }
/** A post as a moderator reviews it. */
export type ReviewItem = { id: number; kind: PostKind; body: string; tags: TagRef[]; author: Person | null; created_at: string; question: QuestionRef }
/** Who erased something for good, and when. */
export type Erased = { by: Person | null; at: string }
/**
 * A deleted post, or a deleted comment with the post it was under. Once erased it has no text. `comments` go with the
 * post when it is erased; `answers` of a question stay.
 */
export type DeletedItem = { id: number; post: ReviewItem; comment: { id: number; body: string; author: Person | null } | null; deleted_at: string; erased: Erased | null; comments: number; answers: number }
export type DeletedPage = { items: DeletedItem[]; next: boolean }
export type ReportItem = { id: number; reason: ReportReason; note: string; reporter: Person | null; created_at: string; post: ReviewItem; comment: { id: number; body: string; author: Person | null } | null }
/** `id` is null for the current version. A removed version has no text; `removed.by` is told to moderators only. */
export type Revision = { id: number | null; title: string | null; body: string; tags: string[]; editor: Person | null; created_at: string; removed: { by: Person | null; at: string } | null }
export type RevisionPage = { question: QuestionRef; kind: PostKind; post_id: number; mine: boolean; moderate: boolean; revisions: Revision[] }
export type Profile = Person & { bio: string; level: number | null; moderator: boolean; joined: string; questions: PostListItem[]; answers: PostListItem[]; approval: { user_id: number; approved: boolean } | null }
export type MyProfile = { handle: string | null; bio: string; points: number; level: number; reputation: boolean; thresholds: number[] }
export type NotificationItem = { id: number; kind: NotificationKind; actor: Person | null; question: QuestionRef; post_id: number; comment_id: number | null; created_at: string; unread: boolean }
/** `moderation` is null for someone who does not moderate. */
export type Counts = { unread: number; moderation: { waiting: number; reports: number } | null }
export type Moderator = { user_id: number; handle: string; name: string }
export type AdminSummary = { members: number; questions: number; waiting: number; reports: number; turnstile: boolean; tags: boolean; login: LoginState }
/** The starter's login settings: Google login on, public signup open, and members limited to Google. */
export type LoginState = { google: boolean; signup: boolean; googleOnly: boolean }

// ---- Input ----

const object = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>
/** Trimmed text with `\n` line ends when its length is in range, else null. */
export function text(value: unknown, [min, max]: readonly [number, number]): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(/\r\n?/g, '\n').trim()
  return clean.length >= min && clean.length <= max ? clean : null
}

/** Lowercase ASCII letters, digits, and single dashes (the approach of `usecase/feedback`). */
export const slugify = (value: string, max = 80) => value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '')

/** A tag's name and address: `C#` is `csharp`, `Node.js` is `node-js`. Null outside 2–35 characters. */
export function parseTag(value: unknown): TagRef | null {
  const name = text(typeof value === 'string' ? value.replace(/\s+/g, ' ') : value, LIMITS.tagName)
  const slug = name && slugify(name.replace(/#/g, 'sharp').replace(/\+/g, 'p'), LIMITS.tagName[1])
  return name && slug && slug.length >= LIMITS.tagName[0] ? { name, slug } : null
}

export type QuestionInput = { title: string; body: string; tags: TagRef[] }
export function parseQuestion(value: unknown): QuestionInput | Fail {
  const raw = object(value)
  const title = text(typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ') : null, LIMITS.title)
  if (!title) return fail(MESSAGES.title)
  const body = text(raw.body, LIMITS.body)
  if (!body) return fail(MESSAGES.question)
  if (!Array.isArray(raw.tags)) return fail(MESSAGES.tags)
  const tags = new Map<string, TagRef>()
  for (const item of raw.tags.slice(0, 50)) {
    const tag = parseTag(item)
    if (!tag) return fail(MESSAGES.tagName)
    if (!tags.has(tag.slug)) tags.set(tag.slug, tag)
  }
  // None at all is refused in the Durable Object, which knows whether there are tags to choose from (`tagIds`).
  if (tags.size > LIMITS.tags[1]) return fail(MESSAGES.tags)
  return { title, body, tags: [...tags.values()] }
}
export function parseAnswer(value: unknown): { body: string } | Fail {
  const body = text(object(value).body, LIMITS.body)
  return body ? { body } : fail(MESSAGES.answer)
}

/** "50, 250, 1000": the points that levels 2, 3, and 4 start at. Null unless there are three, rising. */
export function parseThresholds(value: string): [number, number, number] | null {
  const parts = value.split(',').map(part => part.trim())
  if (parts.length !== 3 || !parts.every(part => /^[1-9]\d{0,6}$/.test(part))) return null
  const [a, b, c] = parts.map(Number) as [number, number, number]
  return a < b && b < c ? [a, b, c] : null
}

/** A positive integer from a path, a query, or a body, or null. */
export function positiveId(value: unknown): number | null {
  const id = typeof value === 'number' ? String(value) : value
  return typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}

// ---- Addresses ----

export const questionPath = (question: Pick<QuestionRef, 'id' | 'slug'>, answerId?: number | null) =>
  `/t/${question.id}/${question.slug}${answerId ? `?jawaban=${answerId}#j-${answerId}` : ''}`
export const postPath = (post: { id: number; kind: PostKind; question: QuestionRef }) => questionPath(post.question, post.kind === 'answer' ? post.id : null)
