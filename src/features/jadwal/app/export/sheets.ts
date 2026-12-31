// The sheets of the Excel file (SPEC 12): one list with a row per lesson period and class, then a week per class and per
// teacher. Pure.
import { clock } from '../../bells'
import { blocksOf } from '../../board'
import type { State } from '../../contract'
import { byId, openDays, periodsOf } from '../../data'
import { DAY_NAMES, roomsOf, type Timetable } from '../../rules'
import type { Sheet } from './xlsx-write'

export function sheetsOf(state: State, timetable: Timetable): Sheet[] {
  const { model } = timetable, days = openDays(state), names = (list: { id: number; name: string }[], ids: number[]) => ids.map(id => byId(list, id)!.name).join(' + ')
  const about = (b: number) => {
    const { subject, classes, teachers } = state.lessons[model.blocks[b]!.lesson]!
    return { classes, subject: byId(state.subjects, subject)!.name, all: names(state.classes, classes), teachers: names(state.teachers, teachers), rooms: roomsOf(timetable, b).map(({ name }) => name).join(' + ') }
  }
  const time = ({ start, end }: { start: number; end: number }) => `${clock(start)}–${clock(end)}`
  /** The periods a placed block covers. */
  const covered = (b: number) => { const { day, period } = timetable.spotOf(b)!, { bell, length } = model.blocks[b]!; return periodsOf(state.bells[bell]!, day).slice(period - 1, period - 1 + length).map((entry, i) => ({ day, period: period + i, ...entry })) }

  const list = model.blocks.flatMap((_, b) => (timetable.at[b]! < 0 ? [] : covered(b).flatMap(({ day, period, start, end }) => {
    const { classes, subject, teachers, rooms } = about(b)
    return classes.map(id => ({ order: [days.indexOf(day), start, state.classes.findIndex(item => item.id === id)], row: [DAY_NAMES[day]!, period, clock(start), clock(end), byId(state.classes, id)!.name, subject, teachers, rooms] }))
  }))).sort((a, b) => a.order[0]! - b.order[0]! || a.order[1]! - b.order[1]! || a.order[2]! - b.order[2]!)

  /** A week: periods down, days across. A teacher with several bell patterns has the periods of each one below each other. */
  const week = (kind: 'class' | 'teacher', { id, name }: { id: number; name: string }): Sheet[] => {
    const own = blocksOf(timetable, kind, id)
    if (!own.length) return []
    const cells = new Map<string, string[]>(), used = [...new Set(own.map(({ b }) => model.blocks[b]!.bell))].sort((a, b) => a - b)
    for (const { b } of own) for (const { day, period } of covered(b)) {
      const { subject, all, teachers, rooms } = about(b), key = `${model.blocks[b]!.bell} ${day} ${period}`
      cells.set(key, [...cells.get(key) ?? [], [subject, kind === 'class' ? teachers : all, rooms].filter(Boolean).join('\n')])
    }
    const rows = used.flatMap(index => {
      const bell = state.bells[index]!, most = Math.max(...days.map(day => periodsOf(bell, day).length))
      return Array.from({ length: most }, (_, i) => {
        // The time of most days stands in front; a day with other times has its own in the cell.
        const times = days.flatMap(day => { const period = periodsOf(bell, day)[i]; return period ? [time(period)] : [] }), usual = times.reduce((a, b) => (times.filter(item => item === b).length > times.filter(item => item === a).length ? b : a))
        return [...(used.length > 1 ? [bell.name] : []), i + 1, usual, ...days.map(day => {
          const texts = cells.get(`${index} ${day} ${i + 1}`), period = periodsOf(bell, day)[i]
          return texts ? [...(time(period!) === usual ? [] : [time(period!)]), ...texts].join('\n') : null
        })]
      })
    })
    return [{ name, widths: [...(used.length > 1 ? [14] : []), 6, 13, ...days.map(() => 24)], rows: [[...(used.length > 1 ? ['Pola jam'] : []), 'Jam', 'Waktu', ...days.map(day => DAY_NAMES[day]!)], ...rows] }]
  }
  return [
    { name: 'Daftar', filter: true, widths: [9, 7, 8, 8, 14, 28, 30, 18], rows: [['Hari', 'Jam', 'Mulai', 'Selesai', 'Kelas', 'Mapel', 'Guru', 'Ruang'], ...list.map(({ row }) => row)] },
    ...state.classes.flatMap(item => week('class', item)), ...state.teachers.flatMap(item => week('teacher', item)),
  ]
}
