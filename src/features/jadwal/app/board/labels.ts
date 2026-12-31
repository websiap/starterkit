// The words on the cards. Worked out once per lesson, not per card and change.
import { DAY_NAMES, type Model, type Timetable } from '../../rules'
import type { State } from '../../contract'
import { clock } from '../../bells'
import { byId, shortNames, teachingOf } from '../../data'
import { HUES } from '../bits'

export type Label = { subject: string; code: string; hue: number; classes: string; teachers: string; short: string; codes: string; missing: boolean; classIds: number[]; teacherIds: number[]; roomIds: number[]; fixed: string }

/** The label of every block of the model. */
export function labelsOf(state: State, model: Model): Label[] {
  const short = shortNames(state.teachers)
  const lessons = state.lessons.map(lesson => {
    const subject = byId(state.subjects, lesson.subject)!, teachers = lesson.teachers.map(id => byId(state.teachers, id)!), classes = lesson.classes.map(id => byId(state.classes, id)!)
    const missing = !teachers.length && teachingOf(state, lesson) !== 'none'
    return {
      subject: subject.name, code: subject.code, hue: HUES[subject.color] ?? 0, missing, classIds: lesson.classes, teacherIds: lesson.teachers, roomIds: lesson.rooms.length ? lesson.rooms : classes.length === 1 && classes[0]!.room ? [classes[0]!.room] : [],
      classes: classes.map(({ name }) => name).join(' + '), teachers: missing ? 'belum punya guru' : teachers.map(({ name }) => name).join(' + ') || 'tanpa guru',
      short: missing ? 'Tanpa guru' : teachers.map(({ id }) => short.get(id)).join('+'), codes: missing ? '?' : teachers.map(({ code }) => code).join('+'),
    }
  })
  return model.blocks.map(({ lesson, fixed }) => ({ ...lessons[lesson]!, fixed: fixed ? `${DAY_NAMES[fixed.day]} jam ${fixed.period}` : '' }))
}

export const roomNames = ({ model, room }: Timetable, b: number) => [...model.blocks[b]!.held, ...(room[b]! >= 0 ? [room[b]!] : [])].map(owner => model.owners[owner]!.name).join(' + ')
export const timeText = (timetable: Timetable, b: number) => { const spot = timetable.spotOf(b); return spot ? `${DAY_NAMES[spot.day]} ${clock(spot.start)}–${clock(spot.end)}` : 'belum mendapat tempat' }

/** Everything about a card in one line, for the bar above the board and for screen readers. */
export function fullText(timetable: Timetable, label: Label, b: number) {
  const { length } = timetable.model.blocks[b]!, rooms = roomNames(timetable, b), site = timetable.at[b]! >= 0 && timetable.model.school.sites.length > 1 ? timetable.siteNames(b) : ''
  return [label.subject, label.classes, label.teachers, `${length} jam`, timeText(timetable, b), rooms && `ruang ${rooms}`, site, label.fixed ? `waktu tetap ${label.fixed}` : timetable.pinned[b] ? 'dikunci' : ''].filter(Boolean).join(' · ')
}
