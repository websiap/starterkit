// Types and limits shared by routes, the Durable Object, and pages. Pure.
import type { ExamSettings } from './kinds'

export type AppError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 502; code?: string }
export const isError = (value: unknown): value is AppError => !!value && typeof value === 'object' && 'error' in value && 'status' in value
export const invalid = (error: string): AppError => ({ error, status: 400 })
export const conflict = (error: string, code?: string): AppError => ({ error, status: 409, ...(code ? { code } : {}) })
export const forbidden = (error: string): AppError => ({ error, status: 403 })
/** A record that is missing, or that this person may not see: the same answer for both. */
export const missing = (what: string): AppError => ({ error: `${what} tidak ditemukan.`, status: 404 })

export const TYPES = ['single', 'multiple', 'truefalse', 'match', 'order', 'category', 'short', 'blank', 'essay'] as const
export type QuestionType = typeof TYPES[number]
export const TYPE_LABELS: Record<QuestionType, string> = {
  single: 'Pilihan ganda', multiple: 'Pilihan ganda kompleks', truefalse: 'Benar/salah', match: 'Menjodohkan', order: 'Mengurutkan',
  category: 'Mengelompokkan', short: 'Isian singkat', blank: 'Isi bagian kosong', essay: 'Uraian',
}

/** What a question holds besides its text, by type, with the key. Never sent to a participant: see `showQuestion`. */
export type Contents = {
  single: { options: { t: string; ok?: boolean }[] }
  multiple: { options: { t: string; ok?: boolean }[] }
  truefalse: { rows: { t: string; ok: boolean }[] }
  match: { pairs: { l: string; r: string }[]; extra: string[] }
  /** `items` in the right order. After a key was corrected in a published exam, `right` holds the right order as places in `items`, so stored answers keep their meaning. */
  order: { items: string[]; right?: number[] }
  category: { groups: string[]; items: { t: string; g: number }[] }
  short: { answers: string[] }
  blank: { blanks: string[][] }
  essay: { rubric: string }
}
type Of<T extends QuestionType, C> = { type: T; content: C }
export type Keyed = { [T in QuestionType]: Of<T, Contents[T]> }[QuestionType]
/** The parts of a question that a bank and an exam's copy share. */
export type QuestionCore = Keyed & { body: string; explanation: string; points: number; audio_id: string | null; audio_plays: number }
export type ExamQuestion = QuestionCore & { id: number; passage_id: number | null; position: number }

/**
 * An answer as it is stored: places count in the question's own order, whatever order the participant saw. By type: a
 * place; places; row → true/false; pair → the right-hand text; places from first to last; item → group; text;
 * blank number (from 1) → text; text.
 */
export type Answer = number | number[] | string | Record<string, boolean | number | string>
export type Answers = Record<string, Answer>

/** What a participant gets of one question: no key, no hint of it, options in their own order. */
export type ShownQuestion = {
  id: number; body: string; points: number; passage: number | null; audio: { id: string; plays: number } | null
} & ({ type: 'single' | 'multiple'; options: string[] } | { type: 'truefalse'; rows: string[] }
  | { type: 'match'; lefts: string[]; rights: string[] } | { type: 'order'; items: string[] }
  | { type: 'category'; groups: string[]; items: string[] } | { type: 'short' | 'blank' | 'essay' })
export type Paper = { questions: ShownQuestion[]; passages: { id: number; body: string }[]; essayMax: number }

export type Exam = { id: number; title: string; subject: string; owner_id: number | null; status: 'draft' | 'published' | 'archived'; settings: ExamSettings; created_at: string; published_at: string | null; released_at: string | null }

export type AttemptStatus = 'active' | 'locked' | 'submitted'
export const VIOLATIONS = ['hidden', 'blur', 'fullscreen'] as const
export type Violation = typeof VIOLATIONS[number]

/** What the exam page sends: the whole state of the attempt, with a `revision` one higher than the last. */
export type SaveInput = { revision: number; answers: Record<string, unknown>; flags: Record<string, unknown>; plays: Record<string, unknown>; violation?: Violation }

/** Every answer to the exam page carries this, so a page that missed a message still learns it. */
export type AttemptState = {
  id: number; status: AttemptStatus; paused: boolean
  /** Milliseconds left, by the server's clock. */
  left: number
  revision: number; violations: number; submitted_by: 'participant' | 'time' | 'proctor' | null
}
export type AttemptPage = AttemptState & {
  title: string; name: string; session: string; submitted_at: string | null; code: string; entry: 'registered' | 'open'
  rules: Pick<ExamSettings, 'watch' | 'full' | 'lock' | 'least' | 'all'>
  /** Left out while paused, locked, or submitted. */
  paper: Paper | null
  answers: Record<string, unknown>; flags: Record<string, true>; plays: Record<string, number>
  /** Only once the exam's settings release it. */
  result: Result | null
}

/** One question with its key and somebody's answer, both in the same places. */
export type ReviewItem = Omit<ExamQuestion, 'position' | 'content' | 'type'> & Keyed & { answer: Answer | null; got: number | null }
export type Review = { items: ReviewItem[]; passages: { id: number; body: string }[] }
export type Ranking = { place: number | null; of: number; top: { place: number; name: string }[]
  /** Nobody works any more and every essay is graded. */
  final: boolean }
/** What the exam's settings let a participant see (SPEC 11). `best`: of all their tries, when there are more. */
export type Result = { score: number | null; waiting: boolean; passed: boolean | null; best: number | null; ranking: Ranking | null; review: Review | null }

/** A submitted attempt on the results page: each participant's best. */
export type ResultRow = { id: number; participant: number | null; name: string; number: string; group: string; session: number; tries: number; score: number | null; seconds: number; violations: number; submitted_at: string; submitted_by: AttemptState['submitted_by'] }
export type ResultsPage = {
  sessions: { id: number; name: string; phase: Phase }[]; rows: ResultRow[]; working: number
  absent: { name: string; number: string; group: string; session: number }[]
  /** Essays that wait, with how many answers. */
  essays: { id: number; n: number; body: string; points: number; waiting: number }[]
}
export type AttemptReview = Review & { id: number; exam_id: number; row: Omit<ResultRow, 'tries'>; session: string; started_at: string; leaves: { kind: Violation; created_at: string }[]; others: { id: number; try: number; score: number | null }[] }
export type EssayAnswer = { attempt: number; name: string; group: string; text: string; points: number | null }
export type EssayPage = { id: number; n: number; body: string; points: number; rubric: string; passage: string | null; answers: EssayAnswer[]; empty: number }
/** For the spreadsheet: points and answers of the attempts that count. */
export type Recap = { questions: ExamQuestion[]; rows: { id: number; scores: Record<string, number | null>; answers: Answers }[] }

/** SPEC 12, over everybody's first try. `ease` and `gap` go from 0 to 1 (`gap` from -1), rounded to two decimals. */
export type Analysis = { count: number; items: ItemFigures[] }
export type ItemFigures = {
  id: number; n: number; type: QuestionType; body: string
  /** Tries whose points for this question are known; null figures have nothing to count yet. */
  count: number; empty: number; ease: number | null
  /** Tries with a complete score, and best minus worst 27% of them; null below 30. */
  scored: number; gap: number | null
  /** `single` only: `idle` is a wrong option that nearly nobody chose. */
  options: { t: string; ok: boolean; chosen: number; idle: boolean }[] | null
  check: 'gap' | 'hard' | null
}
/** What AI can write: the types the import box reads. */
export const AI_TYPES = ['single', 'multiple', 'short', 'blank', 'essay'] as const
export type Suggestion = { attempt: number; points: number; reason: string }
/** What the cards show. Only admins get them (SPEC 13). */
export type LoginCard = { id: number; number: string; name: string; group: string; pin: string }

export const LIMITS = { body: 10_000, passage: 20_000, explanation: 5_000, rubric: 5_000, option: 2_000, answer: 200, essay: 20_000, examQuestions: 200, bankQuestions: 1_000, importRows: 200, importTotal: 2_000, aiMaterial: 20_000, aiQuestions: 20, aiAnswers: 20 } as const

/** Drafts that would lose something: titles of one's own exams, and how many belong to others. */
export type Used = { titles: string[]; others: number }
/** `mine`: this person may change it (the owner or an admin); `own`: they are its owner. */
export type BankSummary = { id: number; name: string; subject: string; shared: boolean; active: boolean; mine: boolean; own: boolean; owner: string; questions: number; used: Used }
export type BankQuestion = QuestionCore & { id: number; passage_id: number | null; tags: string[]; active: boolean; used: Used }
export type BankPassage = { id: number; title: string; body: string }
export type Clip = { id: string; name: string; size: number }
export type BankPage = { bank: Omit<BankSummary, 'questions' | 'used'>; questions: BankQuestion[]; passages: BankPassage[]; clips: Clip[] }

export type Group = { id: number; name: string; participants: number }
/** `pin` only for admins. */
export type ParticipantRow = { id: number; number: string; name: string; group_id: number | null; group_name: string; active: boolean; pin?: string }
export type ImportedRow = { state: 'new' | 'changed' | 'same' | 'wrong'; field?: 'number' | 'name' | 'group'; message?: string }

export type Phase = 'coming' | 'open' | 'done'
export type ExamSummary = { id: number; title: string; subject: string; status: Exam['status']; minutes: number; questions: number; sessions: Record<Phase, number>; own: boolean; owner: string; waiting: number }
/** One question on an exam's page. A draft's come from the banks; `usable` is false while one is switched off. */
export type ExamItem = QuestionCore & { id: number; passage_id: number | null; bank: string | null; bank_id: number | null; usable: boolean; mineBank: boolean }
export type Person = { id: number; name: string }
export type SessionRow = {
  id: number; name: string; room: string; entry: 'registered' | 'open'; code: string; token: string | null; starts_at: string; ends_at: string; phase: Phase; paused: boolean
  /** When it really ends or ended: with its pauses, or closed early. */
  until: string
  max_open: number; ask_group: boolean; groups: Person[]; participants: (Person & { number: string })[]; proctors: Person[]
  expected: number; started: number; submitted: number
  /** Those who were expected and never started this exam. Only for a session that is over. */
  absent: string[]
  problems: string[]
}
export type ExamPage = { exam: Exam; owner: string; own: boolean; items: ExamItem[]; passages: { id: number; body: string }[]; sessions: SessionRow[]; attempts: number; waiting: number }
/** What the session form says while it is filled in. */
export type SessionNotes = { expected: number; taken: string[]; day: number }

/** One attempt as a proctor sees it. Nothing here tells a question, an answer, or a score. */
export type WatchRow = { id: number; participant: number | null; name: string; number: string; group: string; status: AttemptStatus; answered: number; violations: number; started_at: string; submitted_at: string | null; submitted_by: AttemptState['submitted_by']; left: number; held: boolean }
export type LogRow = { id: number; action: string; detail: string; created_at: string; whom: string; who: string }
export type WatchPage = {
  id: number; exam_id: number; title: string; name: string; room: string; entry: 'registered' | 'open'; code: string; token: string | null; starts_at: string; until: string; phase: Phase; paused: boolean
  /** May also close the session: the exam's owner or an admin. */
  owner: boolean; total: number; lock: number; group: string; proctors: string[]
  people: { id: number; name: string; number: string; group: string }[]; rows: WatchRow[]; log: LogRow[]
}
export type WatchEvent = { t: 'row'; row: Omit<WatchRow, 'number'> } | { t: 'online'; id: number; on: boolean } | { t: 'who'; ids: number[] } | { t: 'refresh' }
export type AttemptEvent = { t: 'state'; state: AttemptState } | { t: 'message'; text: string } | { t: 'reload' }

export const FILE_LIMITS = { image: 500 * 1024, audio: 10 * 1024 * 1024 } as const
export type FileKind = keyof typeof FILE_LIMITS
export type StoredFile = { id: string; key: string; kind: FileKind; type: string; size: number }
export const TOO_LARGE: Record<FileKind, string> = { image: 'Gambar terlalu besar (maksimal 500 KB).', audio: 'Audio terlalu besar (maksimal 10 MB). Potong atau kecilkan dulu.' }
export const WRONG_TYPE: Record<FileKind, string> = { image: 'Gambar harus berupa JPEG, PNG, atau WebP.', audio: 'Audio harus berupa MP3 atau M4A.' }
export const NO_FILES = 'Gambar dan audio belum bisa dipakai karena penyimpanan file (R2) belum aktif.'

/** Saves are accepted this long after the deadline, for a slow connection. */
export const GRACE_MS = 30_000

export const TOKEN_WRONG = 'Token salah. Tanyakan kepada pengawas.'
export const TIME_UP = 'Waktu habis. Jawaban terakhir yang tersimpan sudah dikumpulkan.'
export const OTHER_DEVICE = 'Ujian ini sedang dibuka di perangkat lain. Minta pengawas mereset perangkat.'

export const text = (value: unknown): string => typeof value === 'string' ? value.trim() : ''
export const integer = (value: unknown, min: number, max: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null
/** An id from a path (`/x/12`). */
export const idOf = (value: string | undefined): number | null => value && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : null
