// What is wrong with the data before a timetable is made (SPEC 8, "Cek data"), and what a timetable still misses. Pure.
import type { State } from './contract'
import { bellOf, classFree, classHours, freeIn, hoursOf, missing, teacherFree, teacherHours, type StepId } from './data'
import { DAY_NAMES, Timetable, className, compile, conflicts, refusalText, subjectName, why, whyText } from './rules'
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
        errors.push(finding(whyText(model, b, reason), top === 'teacher' ? 'guru' : top === 'class' ? 'kelas' : 'mapel', top === 'teacher' ? 'Atur waktu guru' : top === 'class' ? 'Atur waktu kelas' : 'Atur mapel'))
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

/** What a timetable has and misses. Only when nothing is missing is it complete. */
export function statusOf(state: State, timetable: Timetable, found = conflicts(timetable)) {
  const total = timetable.at.length, placed = timetable.at.reduce((n, s) => n + (s >= 0 ? 1 : 0), 0)
  const noTeacher = missing(state).length, clashes = found.length
  const parts = [total > placed && `${total - placed} pertemuan belum mendapat tempat`, noTeacher && `${noTeacher} pelajaran belum punya guru`, clashes && `${clashes} bentrok`].filter(Boolean)
  return { placed, total, noTeacher, clashes, classGaps: timetable.classGaps, teacherGaps: timetable.teacherGaps, siteDays: timetable.siteDays, complete: !parts.length, text: parts.join(', ') || 'Jadwal lengkap' }
}

/** The blocks without a place, of these classes or of all. */
export const unplaced = ({ at, model }: Timetable, classes: number[] | null = null) =>
  model.blocks.flatMap((block, b) => (at[b]! < 0 && (!classes || model.school.lessons[block.lesson]!.classes.every(id => classes.includes(id))) ? [b] : []))
