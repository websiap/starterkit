// Auto replies and menus (SPEC 7.2 and 7.4): shapes, limits, and validation, shared by the server, routes, and page. Pure.

export const AUTO_KINDS = ['reply', 'menu'] as const
/** `word`: the keyword appears as whole words. `exact`: it is the whole message. `contains`: anywhere, also inside a word. */
export const MATCH_MODES = ['word', 'exact', 'contains'] as const
export const OPTION_ACTIONS = ['open', 'ai', 'human'] as const
export type AutoKind = (typeof AUTO_KINDS)[number]
export type MatchMode = (typeof MATCH_MODES)[number]
export type OptionAction = (typeof OPTION_ACTIONS)[number]

export const MAX_ENTRIES = 100
export const MAX_NAME = 60
/** Body and options together then fit in one message on every channel. */
export const MAX_BODY = 3500
export const MAX_KEYWORDS = 20
export const MAX_KEYWORD = 60
/** With "Kembali" and "Menu utama" these are WhatsApp's 10 rows. */
export const MAX_OPTIONS = 8
export const MAX_LABEL = 20

export const BACK_LABEL = 'Kembali'
export const HOME_LABEL = 'Menu utama'
export const DEFAULT_AI_TEXT = 'Silakan tulis pertanyaan Anda.'
export const DEFAULT_HUMAN_TEXT = 'Baik, tim kami akan membalas di sini.'
/** Marks a gap that the business still has to fill in. */
export const PLACEHOLDER_MARKER = '[LENGKAPI DI SINI]'

export const GAP_MESSAGE = `Lengkapi dulu bagian ${PLACEHOLDER_MARKER} sebelum mengaktifkan.`
export const FULL_MESSAGE = `Maksimal ${MAX_ENTRIES} balasan dan menu.`
export const NOT_FOUND_MESSAGE = 'Balasan tidak ditemukan.'
const INVALID_MESSAGE = 'Data balasan tidak valid.'
const BODY_MESSAGE = 'Isi pesan wajib diisi, maksimal 3.500 karakter.'
const KEYWORDS_MESSAGE = `Kata kunci maksimal ${MAX_KEYWORDS}, masing-masing 1 sampai ${MAX_KEYWORD} karakter.`

/** `targetId` only for `open`; `body` only for `ai` and `human`. */
export interface AutoOptionInput {
  /** The option it was. Kept while its label and action stay the same. */
  id: number | null
  label: string
  action: OptionAction
  targetId: number | null
  body: string | null
}

export interface AutoReplyInput {
  kind: AutoKind
  name: string
  body: string
  matchMode: MatchMode
  /** Normalized. Empty: opened from a menu only, or as the first message. */
  keywords: string[]
  isWelcome: boolean
  enabled: boolean
  options: AutoOptionInput[]
}

export interface AutoOption extends AutoOptionInput {
  id: number
  hits: number
}

export interface AutoReply extends AutoReplyInput {
  id: number
  options: AutoOption[]
  hits: number
  lastHitAt: number | null
}

/** An entry as the page lists it, in checking order. */
export interface AutoReplyItem extends AutoReply {
  warnings: string[]
}

/** One form for messages, keywords, and labels: letters and digits in lower case, one space between words. */
export function normalizeText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

type Parsed = { input: AutoReplyInput } | { error: string }

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
export const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

/** The id in a path, or null. */
export const parseId = (text: string | undefined): number | null => (/^[1-9]\d{0,14}$/.test(text ?? '') ? Number(text) : null)

/** A whole reply or menu from a request body, or the message that says what is wrong with it. */
export function parseAutoReply(body: unknown): Parsed {
  if (!isRecord(body) || !isOneOf(AUTO_KINDS, body.kind)) return { error: INVALID_MESSAGE }
  const { kind, name, body: text, matchMode = 'word', keywords = [], isWelcome = false, enabled = true } = body
  if (!isOneOf(MATCH_MODES, matchMode) || typeof isWelcome !== 'boolean' || typeof enabled !== 'boolean') return { error: INVALID_MESSAGE }
  if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME) {
    return { error: `Nama wajib diisi, maksimal ${MAX_NAME} karakter.` }
  }
  if (typeof text !== 'string' || !text.trim() || text.trim().length > MAX_BODY) return { error: BODY_MESSAGE }

  if (!Array.isArray(keywords) || !keywords.every(k => typeof k === 'string')) return { error: INVALID_MESSAGE }
  const words = [...new Set(keywords.map(normalizeText))]
  if (words.length > MAX_KEYWORDS || words.some(word => !word || word.length > MAX_KEYWORD)) return { error: KEYWORDS_MESSAGE }

  const options = kind === 'menu' ? parseOptions(body.options) : { options: [] }
  if ('error' in options) return options

  const input: AutoReplyInput = { kind, name: name.trim(), body: text.trim(), matchMode, keywords: words, isWelcome, enabled, ...options }
  return enabled && hasGap(input) ? { error: GAP_MESSAGE } : { input }
}

function parseOptions(raw: unknown): { options: AutoOptionInput[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_OPTIONS) return { error: `Menu perlu 1 sampai ${MAX_OPTIONS} pilihan.` }
  const taken = new Set([BACK_LABEL, HOME_LABEL].map(normalizeText))
  const options: AutoOptionInput[] = []
  for (const item of raw) {
    if (!isRecord(item) || !isOneOf(OPTION_ACTIONS, item.action)) return { error: INVALID_MESSAGE }
    const { action } = item
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (!label || label.length > MAX_LABEL) return { error: `Label pilihan wajib diisi, maksimal ${MAX_LABEL} karakter.` }
    // A label without any letter ("2.", "!!") cannot be typed as a choice, or would be read as a number.
    const typed = normalizeText(label)
    if (!/\p{L}/u.test(typed) || taken.has(typed)) return { error: `Label "${label}" sudah dipakai atau tidak boleh dipakai.` }
    taken.add(typed)

    const id = isId(item.id) ? item.id : null
    if (action === 'open') {
      if (!isId(item.targetId)) return { error: `Pilih balasan atau menu untuk "${label}".` }
      options.push({ id, label, action, targetId: item.targetId, body: null })
      continue
    }
    const body = typeof item.body === 'string' ? item.body.trim() : ''
    if (body.length > MAX_BODY) return { error: BODY_MESSAGE }
    options.push({ id, label, action, targetId: null, body: body || (action === 'ai' ? DEFAULT_AI_TEXT : DEFAULT_HUMAN_TEXT) })
  }
  return { options }
}

/** Whether a text of the entry still has a gap to fill in. Such an entry cannot be switched on. */
export function hasGap(entry: Pick<AutoReplyInput, 'body'> & { options: Pick<AutoOptionInput, 'label' | 'body'>[] }): boolean {
  return [entry.body, ...entry.options.flatMap(o => [o.label, o.body ?? ''])].some(text => text.includes(PLACEHOLDER_MARKER))
}

/** One warning per keyword of `entry` that an entry above it has too. `above` is in checking order. */
export function keywordWarnings(entry: Pick<AutoReply, 'keywords'>, above: Pick<AutoReply, 'keywords' | 'name'>[]): string[] {
  return entry.keywords.flatMap((keyword) => {
    const first = above.find(other => other.keywords.includes(keyword))
    return first ? [`Kata kunci "${keyword}" juga ada di "${first.name}", yang dicek lebih dulu.`] : []
  })
}
