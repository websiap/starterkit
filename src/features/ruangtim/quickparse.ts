// Quick create's free text (SPEC "Quick create"): Indonesian dates and times ("besok", "lusa", "Jumat", "25 Des",
// "17.00", "jam 3 sore", "25/12"), `@name` for members, `#label` for labels. Each part found is a token the dialog shows as a chip;
// a dismissed chip leaves its words in the name. Pure: dates are day keys in the company's time zone.
import { addDays, weekday } from './app/format'

export type QuickPerson = { id: number; fullName: string }
export type QuickLabel = { id: number; name: string }

export type QuickContext = {
  /** Today in the company's time zone (`YYYY-MM-DD`). */
  today: string
  /** Now in the company's time zone (`HH:MM`): a time alone means today, or tomorrow once it has passed. */
  now: string
  people: readonly QuickPerson[]
  labels: readonly QuickLabel[]
}

export type QuickToken =
  | { kind: 'date'; key: string; start: number; end: number; text: string; day: string }
  | { kind: 'time'; key: string; start: number; end: number; text: string; time: string }
  | { kind: 'member'; key: string; start: number; end: number; text: string; person: QuickPerson | null; matches: number }
  | { kind: 'label'; key: string; start: number; end: number; text: string; name: string; id: number | null }

export type QuickParse = {
  tokens: QuickToken[]
  /** The name without the parts in use. */
  name: string
  /** The due day and time (`time` null: the default hour), when a date or a time was found. */
  due: { day: string; time: string | null } | null
  memberIds: number[]
  /** Labels to put on the card; `id` null: a new label to create. */
  labels: { id: number | null; name: string }[]
}

const pad = (value: number) => String(value).padStart(2, '0')
const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7,
  agu: 8, agt: 8, agus: 8, agustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
}
const WEEKDAYS: Record<string, number> = { senin: 0, selasa: 1, rabu: 2, kamis: 3, jumat: 4, "jum'at": 4, sabtu: 5, minggu: 6, ahad: 6 }
const MONTH_WORDS = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')
// Letters only: \b would break inside "jum'at".
const B = '(?<![\\p{L}\\p{N}])'
const E = '(?![\\p{L}\\p{N}])'

/** A real day `y-m-d`, or null. */
function dayOf(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
}

/** The hour of `hour` said with a part of the day ("3 sore" = 15). */
function hourOf(hour: number, part: string | undefined): number | null {
  if (hour > 23) return null
  switch (part?.toLowerCase()) {
    case 'pagi': return hour === 12 ? 0 : hour
    case 'siang': return hour < 11 ? hour + 12 : hour
    case 'sore': return hour < 12 ? hour + 12 : hour
    case 'malam': return hour === 12 ? 0 : hour < 6 ? hour : hour < 12 ? hour + 12 : hour
    default: return hour
  }
}

type Found = { start: number; end: number; text: string }

/** Every match of `pattern` (global, unicode, case-insensitive) with its span. */
function* matches(text: string, pattern: string): Generator<RegExpExecArray & { index: number }> {
  const regex = new RegExp(pattern, 'giu')
  for (let match = regex.exec(text); match; match = regex.exec(text)) yield match as RegExpExecArray & { index: number }
}

const normal = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Dates: the first one in the text wins; later ones stay in the name. */
function findDates(text: string, context: QuickContext): (Found & { day: string })[] {
  const { today } = context
  const monday = addDays(today, -weekday(today))
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  const found: (Found & { day: string })[] = []
  const add = (match: RegExpExecArray & { index: number }, day: string | null) => {
    if (day) found.push({ start: match.index, end: match.index + match[0].length, text: match[0], day })
  }
  for (const match of matches(text, `${B}(hari ini|besok|lusa)${E}`)) {
    const word = match[1]!.toLowerCase()
    add(match, word === 'besok' ? addDays(today, 1) : word === 'lusa' ? addDays(today, 2) : today)
  }
  for (const match of matches(text, `${B}minggu depan${E}`)) add(match, addDays(monday, 7))
  for (const match of matches(text, `${B}(?:hari\\s+)?(senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|ahad)(\\s+depan)?${E}(?!\\s+(?:ini|lalu|ke)${E})`)) {
    if (/^minggu depan$/i.test(match[0])) continue
    const target = WEEKDAYS[match[1]!.toLowerCase()]!
    add(match, match[2] ? addDays(monday, 7 + target) : addDays(today, (target - weekday(today) + 7) % 7))
  }
  for (const match of matches(text, `${B}(?:tgl\\.?|tanggal)\\s*(\\d{1,2})${E}(?!\\s*(?:${MONTH_WORDS})${E})`)) {
    const d = Number(match[1])
    add(match, d >= td ? dayOf(ty, tm, d) : dayOf(tm === 12 ? ty + 1 : ty, tm === 12 ? 1 : tm + 1, d))
  }
  for (const match of matches(text, `${B}(?:tgl\\.?\\s*|tanggal\\s+)?(\\d{1,2})\\s*(${MONTH_WORDS})\\.?(?:\\s+(\\d{4}))?${E}`)) {
    const d = Number(match[1])
    const m = MONTHS[match[2]!.toLowerCase()]!
    let day = dayOf(match[3] ? Number(match[3]) : ty, m, d)
    if (day && !match[3] && day < today) day = dayOf(ty + 1, m, d)
    add(match, day)
  }
  for (const match of matches(text, `${B}(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?${E}`)) {
    const [d, m] = [Number(match[1]), Number(match[2])]
    const year = match[3] ? (match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])) : ty
    let day = dayOf(year, m, d)
    if (day && !match[3] && day < today) day = dayOf(ty + 1, m, d)
    add(match, day)
  }
  return found
}

function findTimes(text: string): (Found & { time: string })[] {
  const found: (Found & { time: string })[] = []
  const add = (match: RegExpExecArray & { index: number }, hour: number | null, minute: number) => {
    if (hour !== null && minute < 60) found.push({ start: match.index, end: match.index + match[0].length, text: match[0], time: `${pad(hour)}:${pad(minute)}` })
  }
  for (const match of matches(text, `${B}(?:jam|pukul|pk\\.?)\\s*(\\d{1,2})(?:[.:](\\d{2}))?(?:\\s+(pagi|siang|sore|malam))?${E}`)) {
    // "jam 3" at work means the afternoon: 1 to 6 without a part of the day are 13.00 to 18.00.
    const hour = Number(match[1])
    add(match, match[3] || match[2] || hour < 1 || hour > 6 ? hourOf(hour, match[3]) : hour + 12, Number(match[2] ?? 0))
  }
  for (const match of matches(text, `${B}(\\d{1,2})[.:](\\d{2})(?:\\s+(pagi|siang|sore|malam))?${E}`)) add(match, hourOf(Number(match[1]), match[3]), Number(match[2]))
  for (const match of matches(text, `${B}(\\d{1,2})\\s+(pagi|siang|sore|malam)${E}`)) add(match, hourOf(Number(match[1]), match[2]), 0)
  return found
}

/** People whose name has a word starting with `word`, or whose name without spaces starts with it. */
function peopleFor(word: string, people: readonly QuickPerson[]): QuickPerson[] {
  const wanted = normal(word)
  const exact = people.filter(person => normal(person.fullName).split(/\s+/)[0] === wanted)
  if (exact.length) return exact
  return people.filter(person => {
    const name = normal(person.fullName)
    return name.replace(/\s+/g, '').startsWith(wanted) || name.split(/\s+/).some(part => part.startsWith(wanted))
  })
}

const overlaps = (a: Found, taken: readonly Found[]) => taken.some(b => a.start < b.end && b.start < a.end)

/**
 * The tokens of `text`, the name without them, and what they set. Tokens whose `key` is in `dismissed` are shown but
 * not used: their words stay in the name.
 */
export function quickParse(text: string, context: QuickContext, dismissed: ReadonlySet<string> = new Set()): QuickParse {
  const tokens: QuickToken[] = []
  const taken: Found[] = []
  const take = <T extends Found>(list: T[]) => list.sort((a, b) => a.start - b.start || b.end - a.end).filter(item => {
    if (overlaps(item, taken)) return false
    taken.push(item)
    return true
  })

  for (const match of matches(text, '(?<=^|\\s)@([\\p{L}\\p{N}._-]+)')) {
    const word = match[1]!
    const found = peopleFor(word, context.people)
    const item = { start: match.index, end: match.index + match[0].length, text: match[0] }
    if (overlaps(item, taken)) continue
    taken.push(item)
    tokens.push({ kind: 'member', key: `member:${normal(word)}`, ...item, person: found.length === 1 ? found[0]! : null, matches: found.length })
  }
  for (const match of matches(text, '(?<=^|\\s)#([\\p{L}\\p{N}_-]+)')) {
    const name = match[1]!.replace(/_/g, ' ')
    const item = { start: match.index, end: match.index + match[0].length, text: match[0] }
    if (overlaps(item, taken)) continue
    taken.push(item)
    const existing = context.labels.find(label => normal(label.name) === normal(name))
    tokens.push({ kind: 'label', key: `label:${normal(name)}`, ...item, name: existing?.name ?? name, id: existing?.id ?? null })
  }
  // One date and one time: the first of each that does not overlap what is already taken.
  const date = take(findDates(text, context))[0]
  for (const extra of taken.filter(item => 'day' in item && item !== date)) taken.splice(taken.indexOf(extra), 1)
  if (date) tokens.push({ kind: 'date', key: `date:${normal(date.text)}`, start: date.start, end: date.end, text: date.text, day: date.day })
  const time = take(findTimes(text))[0]
  for (const extra of taken.filter(item => 'time' in item && item !== time)) taken.splice(taken.indexOf(extra), 1)
  if (time) tokens.push({ kind: 'time', key: `time:${normal(time.text)}`, start: time.start, end: time.end, text: time.text, time: time.time })
  tokens.sort((a, b) => a.start - b.start)

  const used = tokens.filter(token => !dismissed.has(token.key) && (token.kind !== 'member' || token.person !== null))
  let name = ''
  let cursor = 0
  for (const token of used) { name += text.slice(cursor, token.start); cursor = token.end }
  name = (name + text.slice(cursor)).replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim()

  const usedDate = used.find((token): token is Extract<QuickToken, { kind: 'date' }> => token.kind === 'date')
  const usedTime = used.find((token): token is Extract<QuickToken, { kind: 'time' }> => token.kind === 'time')
  const due = usedDate ? { day: usedDate.day, time: usedTime?.time ?? null }
    : usedTime ? { day: usedTime.time > context.now ? context.today : addDays(context.today, 1), time: usedTime.time }
    : null
  const memberIds = [...new Set(used.flatMap(token => token.kind === 'member' && token.person ? [token.person.id] : []))]
  const labels = used.flatMap(token => token.kind === 'label' ? [{ id: token.id, name: token.name }] : [])
    .filter((label, index, all) => all.findIndex(other => normal(other.name) === normal(label.name)) === index)
  return { tokens, name, due, memberIds, labels }
}
