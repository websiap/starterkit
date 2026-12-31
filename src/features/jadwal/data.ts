// Calculations on the school's data for the guided page and the server. Pure, like rules.ts.
import { LIMITS, type DraftInfo, type FullBell, type FullClass, type FullLesson, type FullTeacher, type State } from './contract'
import { PRIORITY, WEIGHTS, type BellEntry, type Mark, type SchoolRule, type Weights } from './rules'

export const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const byId = <T extends { id: number }>(list: T[], id: number | null) => list.find(item => item.id === id)

// Lessons and hours.

export const hoursOf = ({ blocks }: { blocks: number[] }) => sum(blocks)
export const lessonsOf = (lessons: FullLesson[], subject: number, classId: number) => lessons.filter(lesson => lesson.subject === subject && lesson.classes.includes(classId))
export const classHours = (state: State, id: number) => sum(state.lessons.filter(lesson => lesson.classes.includes(id)).map(hoursOf))
export const teacherHours = (state: State, id: number) => sum(state.lessons.filter(lesson => lesson.teachers.includes(id)).map(hoursOf))
export const periodsOf = (bell: FullBell, day: number): BellEntry[] => (bell.days[day] ?? []).filter(({ kind }) => kind === 'lesson')
export const DAYS = [1, 2, 3, 4, 5, 6, 7]
export const weekOf = (bell: FullBell) => sum(DAYS.map(day => periodsOf(bell, day).length))
export const teachingOf = (state: State, lesson: FullLesson) => byId(state.subjects, lesson.subject)?.teaching ?? 'teacher'
/** Lessons that need a teacher and have none. */
export const missing = (state: State) => state.lessons.filter(lesson => !lesson.teachers.length && teachingOf(state, lesson) !== 'none')
/** Periods a week that need a teacher. Classes together count once, two teachers twice. */
export const taught = (state: State, subject?: number) =>
  sum(state.lessons.filter(lesson => teachingOf(state, lesson) !== 'none' && (!subject || lesson.subject === subject)).map(lesson => hoursOf(lesson) * Math.max(1, lesson.teachers.length)))
export const levelsOf = (classes: FullClass[]) => [...new Set(classes.map(({ level }) => level))]

/** The blocks of a subject for these classes as "2+2+1", '' for none, or null when the classes differ. */
export function splitOf(lessons: FullLesson[], subject: number, classes: number[]): string | null {
  const found = new Set(classes.map(id => lessonsOf(lessons, subject, id).map(({ blocks }) => blocks.join('+')).join(' ')))
  return found.size > 1 ? null : [...found][0] ?? ''
}
/** "2+2+1" as blocks. Throws with a message for the person who typed it. */
export function parseSplit(text: string): number[] {
  const clean = text.replace(/\s+/g, '')
  if (!/^\d+(\+\d+)*$/.test(clean)) throw new Error('Blok harus ditulis seperti 2+2+1.')
  const blocks = clean.split('+').map(Number)
  if (blocks.length > LIMITS.blocks) throw new Error(`Paling banyak ${LIMITS.blocks} pertemuan seminggu.`)
  if (blocks.some(length => length < 1 || length > LIMITS.blockLength)) throw new Error(`Satu pertemuan 1 sampai ${LIMITS.blockLength} jam.`)
  return blocks
}
const NUMBERS = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh']
export function splitWords(blocks: number[]): string {
  const list = [...blocks], last = list.pop()
  const hours = !list.length ? `${last}` : blocks.every(length => length === last) ? `masing-masing ${last}` : `${list.join(', ')}${list.length > 1 ? ',' : ''} dan ${last}`
  return `${NUMBERS[blocks.length]} pertemuan: ${hours} jam`
}
/** Usual ways to divide a number of hours, the best first; none when no division fits the limits. */
export function splitOptions(hours: number): number[][] {
  if (!Number.isInteger(hours) || hours < 1 || hours > LIMITS.blocks * LIMITS.blockLength) return []
  const packed = (size: number) => [...Array<number>(Math.floor(hours / size)).fill(size), ...(hours % size ? [hours % size] : [])]
  const even = (count: number) => Array.from({ length: count }, (_, i) => Math.floor(hours / count) + (i < hours % count ? 1 : 0))
  const found = new Map<string, number[]>()
  for (const blocks of [packed(2), even(Math.ceil(hours / 3)), packed(3), packed(4), packed(5), packed(6), even(Math.ceil(hours / 6)), packed(1)]) {
    if (blocks.length <= LIMITS.blocks) found.set(blocks.join('+'), blocks)
  }
  return [...found.values()]
}

// Teachers.

export const loadOf = (state: State, teacher: FullTeacher) => teacher.load ?? state.about.load
const meets = (mark: Mark, day: number, { start, end }: BellEntry) => mark.day === day && mark.start < end && start < mark.end
export const marksOf = (state: State, kind: State['times'][number]['kind'], id: number) => state.times.find(item => item.kind === kind && item.id === id)?.marks ?? []
/**
 * The most periods a week that fit in the time a teacher, class, or room is not marked "no". Periods of different
 * patterns can overlap; then as many count as fit one after another.
 */
export function freeIn(state: State, kind: 'teacher' | 'class' | 'room', id: number, bells: FullBell[], perDay = Infinity) {
  const no = marksOf(state, kind, id).filter(({ mark }) => mark === 'no')
  return sum(DAYS.map(day => {
    let count = 0, last = 0
    for (const period of bells.flatMap(bell => periodsOf(bell, day)).sort((a, b) => a.end - b.end)) if (period.start >= last && !no.some(mark => meets(mark, day, period))) { count++; last = period.end }
    return Math.min(count, perDay)
  }))
}
export const bellOf = (state: State, lesson: { classes: number[] }) => byId(state.bells, byId(state.classes, lesson.classes[0])!.bell)!
/** Periods a week a teacher can teach, in the patterns of their lessons; without `perDay` it leaves out the teacher's maximum a day. */
export function teacherFree(state: State, teacher: number, perDay = byId(state.teachers, teacher)?.maxPerDay ?? Infinity) {
  const own = new Set(state.lessons.filter(lesson => lesson.teachers.includes(teacher)).map(lesson => bellOf(state, lesson)))
  return freeIn(state, 'teacher', teacher, own.size ? [...own] : state.bells.slice(0, 1), perDay)
}

/**
 * A teacher for every lesson that has none and needs one: nobody above their load or free time (Bagikan otomatis).
 * When nobody has room, lessons given in this run move to other teachers to make it. Returns the lessons with a teacher.
 */
export function share(state: State): Map<number, number> {
  const given = new Map<number, number>()
  const load = new Map(state.teachers.map(({ id }) => [id, teacherHours(state, id)]))
  // Hours and free periods per teacher and bell pattern.
  const used = new Map<string, number>(), free = new Map<string, number>()
  const key = (teacher: number, bell: number) => `${teacher} ${bell}`
  for (const lesson of state.lessons) for (const id of lesson.teachers) { const k = key(id, bellOf(state, lesson).id); used.set(k, (used.get(k) ?? 0) + hoursOf(lesson)) }
  for (const { id, maxPerDay } of state.teachers) for (const bell of state.bells) free.set(key(id, bell.id), freeIn(state, 'teacher', id, [bell], maxPerDay ?? Infinity))
  const levelOf = (lesson: FullLesson) => byId(state.classes, lesson.classes[0])!.level
  /** Subject and level pairs a teacher already has, so a level keeps its teacher. */
  const knows = new Map<string, number>()
  const note = (lesson: FullLesson, teacher: number, by: 1 | -1) => {
    const hours = hoursOf(lesson) * by, k = key(teacher, bellOf(state, lesson).id), known = `${teacher} ${lesson.subject} ${levelOf(lesson)}`
    load.set(teacher, load.get(teacher)! + hours); used.set(k, (used.get(k) ?? 0) + hours); knows.set(known, (knows.get(known) ?? 0) + by)
    if (by > 0) given.set(lesson.id, teacher); else given.delete(lesson.id)
  }
  for (const lesson of state.lessons) for (const id of lesson.teachers) { const known = `${id} ${lesson.subject} ${levelOf(lesson)}`; knows.set(known, (knows.get(known) ?? 0) + 1) }

  const canTake = (teacher: number, lesson: FullLesson) => {
    const hours = hoursOf(lesson), k = key(teacher, bellOf(state, lesson).id)
    return load.get(teacher)! + hours <= loadOf(state, byId(state.teachers, teacher)!) && (used.get(k) ?? 0) + hours <= free.get(k)!
  }
  const able = (lesson: FullLesson): number[] => {
    if (teachingOf(state, lesson) === 'class_teacher') { const own = byId(state.classes, lesson.classes[0])!.teacher; return own ? [own] : [] }
    const known = (id: number) => (knows.get(`${id} ${lesson.subject} ${levelOf(lesson)}`) ? 1 : 0)
    return state.teachers.filter(({ subjects }) => subjects.includes(lesson.subject)).map(({ id }) => id).sort((a, b) => known(b) - known(a) || load.get(a)! - load.get(b)!)
  }
  // `depth` is how many lessons may move for this one; the steps bound the search in a school that has too few teachers.
  let steps = 50_000
  const place = (lesson: FullLesson, depth: number, moving: number[]): boolean => {
    const teachers = able(lesson), ready = teachers.find(id => canTake(id, lesson))
    if (ready !== undefined) { note(lesson, ready, 1); return true }
    if (!depth) return false
    for (const teacher of teachers) for (const other of state.lessons.filter(({ id }) => given.get(id) === teacher && !moving.includes(id))) {
      if (--steps < 0) return false
      note(other, teacher, -1)
      if (canTake(teacher, lesson)) {
        note(lesson, teacher, 1)
        if (place(other, depth - 1, [...moving, other.id])) return true
        note(lesson, teacher, -1)
      }
      note(other, teacher, 1)
    }
    return false
  }
  // Lessons with the least choice first, then the longest.
  const todo = missing(state).map(lesson => ({ lesson, choice: able(lesson).length })).sort((a, b) => a.choice - b.choice || hoursOf(b.lesson) - hoursOf(a.lesson))
  for (const { lesson } of todo) [0, 1, 2, 3].some(depth => place(lesson, depth, [lesson.id]))
  return given
}

/** Pasted lines of teachers: a name, and after a tab or " - " the subjects, separated with commas. */
export function readTeachers(text: string, state: Pick<State, 'teachers' | 'subjects'>) {
  const rows: { name: string; subjects: number[]; unknown: string[]; exists: boolean }[] = []
  for (const line of text.split(/\r?\n/)) {
    const parts = /^\s*(.*?)(?:\s*\t\s*|\s+-\s+)(.*)$/.exec(line), rest = parts?.[2] ?? ''
    const name = (parts?.[1] ?? line).replace(/\s+/g, ' ').trim()
    if (!name || rows.some(row => same(row.name, name))) continue
    const subjects = new Set<number>(), unknown: string[] = []
    for (const word of rest.split(/[,\t;]/).map(item => item.trim()).filter(Boolean)) {
      const subject = state.subjects.find(item => same(item.name, word) || same(item.code, word))
      if (subject) subjects.add(subject.id); else unknown.push(word)
    }
    rows.push({ name, subjects: [...subjects], unknown, exists: state.teachers.some(teacher => same(teacher.name, name)) })
  }
  return rows
}

// Names.

/** Names for small cells: the first name with its title, and only as much more as tells teachers apart. */
export function shortNames(teachers: Pick<FullTeacher, 'id' | 'name' | 'code'>[]): Map<number, string> {
  const forms = teachers.map(({ name, code }) => {
    const words = name.trim().split(/\s+/)
    const n = words.length > 1 && /^(pak|bu|ibu|bapak|ustadz|ustadzah|(ust|ustz|kh|dr|drs|ir|hj|h)\.?)$/i.test(words[0]) ? 2 : 1
    const first = words.slice(0, n).join(' '), next = words[n]
    return [first, ...(next ? [`${first} ${next[0]}.`, `${first} ${next}`] : []), `${first} ${code}`]
  })
  return new Map(teachers.map(({ id }, i) => {
    const rivals = forms.filter((other, j) => j !== i && same(other[0], forms[i][0]))
    return [id, forms[i].find((form, n) => (rivals.length ? n > 0 && !rivals.some(other => other.includes(form)) : true)) ?? forms[i][forms[i].length - 1]]
  }))
}

/** A code that is not taken, from a name: "Fauzan Hakim" gives FAH. Codes are compared without case. */
export function codeFor(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(code => code.toUpperCase()))
  const words = name.toUpperCase().normalize('NFKD').replace(/[^A-Z0-9 -]/g, '').split(/[ -]+/).filter(Boolean)
  const flat = words.join('') || 'X'
  const short = words.every(word => /\d/.test(word) || word.length <= 4) && name.trim().length <= 6 ? name.trim().toUpperCase().replace(/\s+/g, '') : ''
  const initial = words[0]?.length === 1 && words[1] ? words[0] + words[1].slice(0, 3) : ''
  const tries = [short, initial, words.length > 2 ? words.slice(0, 3).map(word => word[0]).join('') : '', flat.slice(0, 2) + (words[1]?.[0] ?? flat[2] ?? ''), flat.slice(0, 3), flat.slice(0, 4)]
  const free = tries.find(code => code.length > 1 && !used.has(code))
  if (free) return free
  for (let n = 1; ; n++) if (!used.has(flat.slice(0, 2) + n)) return flat.slice(0, 2) + n
}

// The guided page.

export const TOO_MANY_DRAFTS = `Paling banyak ${LIMITS.drafts} draf per semester. Hapus yang tidak dipakai.`
/** Answers to a save that is out of date. The board reads the draft or the data again. */
export const STALE_DRAFT = 'Draf ini sudah diubah di tempat lain. Muat ulang untuk melanjutkan.'
export const STALE_DATA = 'Data sekolah sudah diubah di tempat lain. Muat ulang untuk melanjutkan.'
/** The drafts that count for the limit; a published or archived timetable does not. */
export const draftsOf = (state: State) => state.drafts.filter(({ status }) => status === 'draft')
export const publishedOf = (state: State) => state.drafts.find(({ status }) => status === 'published')
/** The name to propose when a draft is published: its own, or that of the term while it only has a number. Never one that another timetable has. */
export function publishName(state: State, { id, name }: Pick<DraftInfo, 'id' | 'name'>): string {
  const taken = new Set(state.drafts.filter(item => item.id !== id).map(item => item.name.toLowerCase())), copied = name.replace(/^(Salinan )+/, '')
  const own = /^Draf \d+$/.test(copied) ? `Jadwal ${byId(state.terms, state.term)?.name ?? ''}`.trim() : copied
  if (own.length <= 60 && !taken.has(own.toLowerCase())) return own
  const base = own.replace(/ \(\d+\)$/, '')
  for (let n = 2; ; n++) { const next = `${base.slice(0, 60 - ` (${n})`.length).trim()} (${n})`; if (!taken.has(next.toLowerCase())) return next }
}

export type StepId = 'jam' | 'kelas' | 'mapel' | 'guru' | 'tugas' | 'buat'
export type Step = { id: StepId; label: string; note: string; state: 'done' | 'todo' | 'bad' }
export const orderOf = (state: State) => DAYS.map((_, i) => (state.about.firstDay - 1 + i) % 7 + 1)
/** The days that some pattern uses, from the first day of the school's week. */
export const openDays = (state: State) => orderOf(state).filter(day => state.bells.some(bell => periodsOf(bell, day).length))
export const bellOfClass = (state: State, item: FullClass) => byId(state.bells, item.bell)!
export const classFree = (state: State, item: FullClass) => freeIn(state, 'class', item.id, [bellOfClass(state, item)])
export const overfull = (state: State) => state.classes.filter(item => classHours(state, item.id) > classFree(state, item))
export const overloaded = (state: State) => state.teachers.filter(({ id }) => teacherHours(state, id) > teacherFree(state, id))
/** Subjects with hours that nobody can teach yet. */
export const uncovered = (state: State) => state.subjects.filter(({ id, teaching }) => teaching !== 'none' && taught(state, id) > 0 && (teaching === 'class_teacher'
  ? state.lessons.some(lesson => lesson.subject === id && !lesson.teachers.length && !byId(state.classes, lesson.classes[0]!)!.teacher)
  : !state.teachers.some(teacher => teacher.subjects.includes(id))))

/** What each step has, and what it still needs. */
export function stepsOf(state: State): Step[] {
  const { classes, lessons, subjects, teachers } = state, drafts = draftsOf(state).length, published = publishedOf(state) !== undefined
  const over = levelsOf(overfull(state)), none = uncovered(state).length, left = missing(state).length, heavy = overloaded(state).length
  const weeks = [...new Set(state.bells.map(weekOf))]
  return [
    { id: 'jam', label: 'Jam belajar', note: `${weeks.join(' / ')} jam seminggu`, state: classes.length ? 'done' : 'todo' },
    { id: 'kelas', label: 'Kelas', note: classes.length ? `${classes.length} kelas` : 'Belum ada', state: classes.length ? 'done' : 'todo' },
    { id: 'mapel', label: 'Mapel', note: over.length ? `${over.join(', ')} kelebihan jam` : lessons.length ? `${subjects.length} mapel` : 'Belum ada', state: over.length ? 'bad' : lessons.length && classes.every(({ id }) => classHours(state, id)) ? 'done' : 'todo' },
    { id: 'guru', label: 'Guru', note: !teachers.length ? 'Belum ada' : none ? `${none} mapel tanpa guru` : `${teachers.length} guru`, state: teachers.length && !none ? 'done' : 'todo' },
    { id: 'tugas', label: 'Pembagian tugas', note: heavy ? `${heavy} guru kelebihan jam` : left ? `${left} belum dibagi` : lessons.length ? 'Semua sudah dibagi' : 'Belum ada', state: heavy ? 'bad' : left || !lessons.length ? 'todo' : 'done' },
    { id: 'buat', label: 'Buat jadwal', note: published ? 'Sudah terbit' : drafts ? `${drafts} draf` : 'Belum ada', state: published || drafts ? 'done' : 'todo' },
  ]
}

/** The teachers a number of periods needs: by load, but not fewer than the lessons that run at the same time. */
export function teachersNeeded(hours: number, load: number, week: number) {
  const byLoad = Math.ceil(hours / Math.max(1, load)), atOnce = Math.ceil(hours / Math.max(1, week))
  return { need: Math.max(byLoad, atOnce), atOnce, limited: atOnce > byLoad }
}

/** Why lessons have no teacher after sharing out, per subject. */
export function reasonsLeft(state: State): string {
  const found = new Map<number, number>()
  for (const { subject } of missing(state)) found.set(subject, (found.get(subject) ?? 0) + 1)
  return [...found].map(([id, n]) => {
    const { name, teaching } = byId(state.subjects, id)!, without = uncovered(state).some(item => item.id === id)
    return `${name} (${n}, ${without ? teaching === 'class_teacher' ? 'guru kelas belum dipilih' : 'belum ada guru mapel' : 'beban atau jam kosong guru penuh'})`
  }).join('; ')
}

const listed = (names: string[]) => (names.length < 3 ? names.join(' dan ') : `${names.slice(0, -1).join(', ')}, dan ${names.at(-1)}`)
/** A rule of the school in words, and for whom it holds. */
export function ruleText(state: State, { kind, subjects, classes, teachers, edge, n }: Omit<SchoolRule, 'id'>): { text: string; scope: string } {
  const names = (list: { id: number; name: string }[], ids: number[]) => ids.flatMap(id => byId(list, id)?.name ?? []), what = listed(names(state.subjects, subjects))
  const text = {
    apart: `${what} tidak di hari yang sama`, next: `${what} tidak berurutan`, only: `${what} hanya di ${n} jam ${edge === 'first' ? 'pertama' : 'terakhir'}`, together: `${what} serentak di jam yang sama`,
    patterns: n ? `Mengajar di lebih dari satu pola jam paling banyak ${n} hari seminggu` : 'Tidak mengajar di lebih dari satu pola jam pada hari yang sama',
  }[kind]
  const few = (list: string[], all: string) => (!list.length ? all : list.length > 6 ? `${list.slice(0, 5).join(', ')}, dan ${list.length - 5} lainnya` : list.join(', '))
  return { text, scope: kind === 'patterns' ? few(names(state.teachers, teachers), 'Semua guru') : few(names(state.classes, classes), 'Semua kelas') }
}

/** What the solver counts for each soft rule, from the school's choices. */
export const weightsOf = ({ about: { priorities } }: State): Weights => ({ ...WEIGHTS, classGaps: PRIORITY[priorities.classGaps], teacherGaps: PRIORITY[priorities.teacherGaps], spread: PRIORITY[priorities.spread], even: PRIORITY[priorities.even] })
