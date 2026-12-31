// What is wrong with the data before a timetable is made (SPEC 8, "Cek data"), and what a timetable still misses. Pure.
import type { FullBell, FullClass, State } from './contract'
import { bellOf, byId, classFree, classHours, freeIn, hoursOf, missing, periodsOf, ruleText, sum, teacherFree, teacherHours, type StepId } from './data'
import { DAY_NAMES, Timetable, className, compile, conflicts, refusalText, subjectName, why, whyText, type Model } from './rules'
import type { Fixed } from './solver'

/** One finding and the step where it is put right; the button there says `action`. */
export type Finding = { text: string; fix: { step: StepId; action: string } | null }

/** `kept` are the blocks that stay where they are in the draft to start from. */
export function checkData(state: State, model = compile(state), kept: Fixed[] = []): { errors: Finding[]; warnings: Finding[] } {
  const errors: Finding[] = [], warnings: Finding[] = []
  const finding = (text: string, step: StepId, action: string): Finding => ({ text, fix: { step, action } })
  const nameOf = (b: number) => `${subjectName(model, b)} ${className(model, b)}`

  const full = new Set<number>()
  for (const item of state.classes) {
    const n = classHours(state, item.id), m = classFree(state, item)
    if (n > m) { full.add(item.id); errors.push(finding(`${item.name}: ${n} jam pelajaran, hanya ada ${m} jam.`, 'mapel', 'Atur jam mapel')) }
    if (!n) warnings.push(finding(`${item.name} belum punya pelajaran.`, 'mapel', 'Isi mapel'))
  }
  const without = missing(state).length
  if (without) warnings.push(finding(`${without} pelajaran belum punya guru. Tempatnya tetap dicarikan, tanpa melihat jadwal guru.`, 'tugas', 'Bagi tugas'))
  for (const { id, name, maxPerDay } of state.teachers) {
    const n = teacherHours(state, id), m = teacherFree(state, id), free = teacherFree(state, id, Infinity)
    if (n > free) errors.push(finding(`${name}: ${n} jam mengajar, hanya ada ${free} jam kosong.`, 'tugas', 'Kurangi tugasnya'))
    else if (n > m) errors.push(finding(`${name}: ${n} jam mengajar, hanya bisa ${m} jam dengan paling banyak ${maxPerDay} jam sehari.`, 'tugas', 'Kurangi tugasnya'))
    else if (n && n >= m * 0.9) warnings.push(finding(`${name}: ${n} jam mengajar, bisa ${m} jam. Jadwalnya akan sulit disusun.`, 'tugas', 'Lihat tugasnya'))
  }

  errors.push(...checkRules(state, model))

  // Rooms that lessons cannot do without.
  state.rooms.forEach(({ id, name, capacity }) => {
    const own = state.lessons.filter((lesson, l) => {
      const { rooms, held } = model.blocks[model.lessons[l]!.first]!, only = held.length ? held : rooms.length === 1 ? rooms : []
      return only.some(owner => model.owners[owner]?.kind === 'room' && model.owners[owner].id === id)
    })
    const users = new Set(own.flatMap(({ classes }) => classes))
    if (users.size === 1 && full.has([...users][0]!)) return // the class says it already
    const n = own.reduce((sum, lesson) => sum + hoursOf(lesson), 0), m = capacity * freeIn(state, 'room', id, [...new Set(own.map(lesson => bellOf(state, lesson)))])
    if (n > m) errors.push(finding(`Ruang ${name}: ${n} jam pelajaran, hanya cukup untuk ${m} jam.`, 'mapel', 'Atur ruang'))
  })

  // Blocks that have no place even when no other lesson is there.
  const empty = new Timetable(model)
  model.lessons.forEach(({ first, count, oncePerDay }) => {
    const open = new Set<number>(), taken = new Set<number>()
    let free = 0
    for (let b = first; b < first + count; b++) {
      const { fixed, spots, rooms } = model.blocks[b]!
      if (fixed) { taken.add(fixed.day); continue }
      free++
      const days = spots.flatMap(({ day }, s) => (rooms.some(room => !empty.closed(b, s, room)) ? [day] : []))
      if (!days.length) {
        const reason = why(empty, b), top = model.owners[reason.reasons[0]?.owner ?? -1]?.kind
        const [step, action]: readonly [StepId, string] = reason.reasons[0]?.rule === 'H12' ? RULES : top === 'teacher' ? ['guru', 'Atur waktu guru'] : top === 'class' ? ['kelas', 'Atur waktu kelas'] : ['mapel', 'Atur mapel']
        errors.push(finding(whyText(model, b, reason), step, action))
        return
      }
      for (const day of days) open.add(day)
    }
    for (const day of taken) open.delete(day)
    if (oncePerDay && free > open.size) errors.push(finding(`${nameOf(first)}: ${count} pertemuan seminggu, tetapi hanya ada ${open.size + taken.size} hari yang bisa.`, 'mapel', 'Atur mapel'))
  })

  // Locked lessons and fixed times that are in each other's way.
  for (const { b, s, room } of kept) empty.place(b, s, room)
  model.blocks.forEach(({ fixed, spots, rooms }, b) => {
    if (!fixed || empty.at[b]! >= 0) return
    const s = spots.findIndex(({ day, period }) => day === fixed.day && period === fixed.period)
    if (s < 0) errors.push(finding(`Waktu tetap ${nameOf(b)}: ${DAY_NAMES[fixed.day]} tidak punya jam ke-${fixed.period}.`, 'mapel', 'Atur waktu tetap'))
    else empty.place(b, s, rooms.find(room => !empty.refusal(b, s, room)) ?? rooms[0]!)
  })
  for (const conflict of conflicts(empty)) {
    const { block, by } = conflict, isFixed = [block, by].some(b => model.blocks[b]?.fixed)
    const text = `${model.blocks[block]!.fixed ? 'Waktu tetap' : 'Tetap di tempatnya'}: ${nameOf(block)}. ${refusalText(empty, block, conflict, empty.spotOf(block)!)}`
    errors.push(isFixed ? finding(text, 'mapel', 'Atur waktu tetap') : { text, fix: null })
  }
  return { errors, warnings }
}

const RULES = ['buat', 'Lihat aturan'] as const
/** Strict rules of the school (SPEC 13) that cannot be kept, whatever the timetable. */
function checkRules(state: State, model: Model): Finding[] {
  const found: string[] = [], openIn = (item: FullClass, day: number) => periodsOf(byId(state.bells, item.bell)!, day).length, days = [1, 2, 3, 4, 5, 6, 7]
  for (const rule of state.rules) {
    if (!rule.strict) continue
    /** A bell pattern with only the periods the rule leaves. */
    const edgeOf = (bell: FullBell): FullBell => ({ ...bell, days: Object.fromEntries(days.map(day => [day, periodsOf(bell, day).slice(...(rule.edge === 'first' ? [0, rule.n] : [-rule.n]))])) })
    const { text } = ruleText(state, rule), within = state.classes.filter(({ id }) => !rule.classes.length || rule.classes.includes(id))
    for (const item of within) {
      const own = state.lessons.filter(lesson => rule.subjects.includes(lesson.subject) && lesson.classes.includes(item.id))
      if (rule.kind === 'apart' && new Set(own.map(({ subject }) => subject)).size > 1) {
        // The days of a subject are its blocks; lessons of one subject can share a day.
        const need = sum(rule.subjects.map(id => Math.max(0, ...own.filter(({ subject }) => subject === id).map(({ blocks }) => blocks.length)))), have = days.filter(day => openIn(item, day)).length
        if (need > have) found.push(`${text}: ${item.name} perlu ${need} hari, hanya ada ${have}.`)
      }
      if (rule.kind === 'only') {
        const need = sum(own.map(hoursOf)), have = freeIn(state, 'class', item.id, [edgeOf(byId(state.bells, item.bell)!)])
        if (need > have) found.push(`${text}: ${item.name} punya ${need} jam, hanya ada ${have}.`)
      }
    }
    if (rule.kind === 'only') for (const { id, name, maxPerDay } of state.teachers) {
      const own = state.lessons.filter(lesson => lesson.teachers.includes(id) && rule.subjects.includes(lesson.subject) && lesson.classes.some(one => within.some(item => item.id === one)))
      const need = sum(own.map(hoursOf)), have = freeIn(state, 'teacher', id, [...new Set(own.map(lesson => bellOf(state, lesson)))].map(edgeOf), maxPerDay ?? Infinity)
      if (need > have) found.push(`${text}: ${name} mengajarnya ${need} jam, hanya ada ${have}.`)
    }
    if (rule.kind === 'together') {
      const seen = new Set<number>(), empty = new Timetable(model)
      model.blocks.forEach(({ partners, lesson, index }, b) => {
        const own = partners.filter(partner => partner.rule === state.rules.indexOf(rule) && partner.b > b)
        if (index || !own.length || seen.has(lesson)) return
        for (const { b: other } of own) {
          const one = state.lessons[lesson]!, two = state.lessons[model.blocks[other]!.lesson]!, name = `${subjectName(model, b)} ${className(model, b)} dan ${className(model, other)} harus serentak`
          const same = one.teachers.find(id => two.teachers.includes(id))
          if (same !== undefined) { found.push(`${name}, tetapi gurunya sama: ${byId(state.teachers, same)!.name}.`); seen.add(model.blocks[other]!.lesson); continue }
          if (one.blocks.join('+') !== two.blocks.join('+')) found.push(`${name}, tetapi pembagian jamnya berbeda: ${one.blocks.join('+')} dan ${two.blocks.join('+')}.`)
          else if (!shareTime(empty, b, other)) found.push(`${name}, tetapi tidak ada waktu yang bisa untuk keduanya.`)
          else continue
          seen.add(model.blocks[other]!.lesson)
        }
      })
    }
  }
  return found.map(text => ({ text, fix: { step: RULES[0], action: RULES[1] } }))
}
/** Whether two blocks can be at the same time when nothing else is there. */
function shareTime(empty: Timetable, a: number, b: number): boolean {
  const { blocks } = empty.model, one = blocks[a]!, two = blocks[b]!
  return one.spots.some((spot, s) => one.rooms.some(room => {
    if (empty.closed(a, s, room)) return false
    empty.place(a, s, room)
    const fits = two.spots.some((other, t) => other.day === spot.day && other.start === spot.start && two.rooms.some(own => !empty.refusal(b, t, own)))
    empty.remove(a)
    return fits
  }))
}

/** What a timetable has and misses. Only when nothing is missing is it complete. */
export function statusOf(state: State, timetable: Timetable, found = conflicts(timetable)) {
  const total = timetable.at.length, placed = timetable.at.reduce((n, s) => n + (s >= 0 ? 1 : 0), 0)
  const noTeacher = missing(state).length, clashes = found.length
  const parts = [total > placed && `${total - placed} pertemuan belum mendapat tempat`, noTeacher && `${noTeacher} pelajaran belum punya guru`, clashes && `${clashes} bentrok`].filter(Boolean)
  return { placed, total, noTeacher, clashes, classGaps: timetable.classGaps, teacherGaps: timetable.teacherGaps, siteDays: timetable.siteDays, wishes: brokenWishes(state, timetable), complete: !parts.length, text: parts.join(', ') || 'Jadwal lengkap' }
}

/** The rules that are only wishes, and how often this timetable breaks them. */
function brokenWishes(state: State, timetable: Timetable) {
  const counts = timetable.brokenRules()
  return state.rules.flatMap((rule, r) => (counts[r] && !rule.strict ? [{ id: rule.id, count: counts[r], text: ruleText(state, rule).text }] : []))
}

/** The blocks without a place, of these classes or of all. */
export const unplaced = ({ at, model }: Timetable, classes: number[] | null = null) =>
  model.blocks.flatMap((block, b) => (at[b]! < 0 && (!classes || model.school.lessons[block.lesson]!.classes.every(id => classes.includes(id))) ? [b] : []))
