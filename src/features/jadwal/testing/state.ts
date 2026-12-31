// A small state for tests: one bell pattern, two subjects, three classes, and whatever a test adds.
import { NEW_BELL, daysOf } from '../bells'
import type { FullLesson, FullTeacher, State } from '../contract'

export const bell = { id: 1, name: 'Umum', days: daysOf(NEW_BELL) }
export const teacher = (id: number, more: Partial<FullTeacher> = {}): FullTeacher => ({ id, name: `Guru ${id}`, code: `G${id}`, load: null, maxPerDay: null, subjects: [1], ...more })
export const lesson = (id: number, blocks: number[], more: Partial<FullLesson> = {}): FullLesson => ({ id, subject: 1, classes: [1], teachers: [], rooms: [], blocks, acrossBreak: false, allRooms: false, fixed: [], note: '', ...more })
export const school = (more: Partial<State>): State => ({
  term: 1, terms: [], sites: [], travel: 15, bells: [bell], rooms: [], times: [], teachers: [], lessons: [], rules: [],
  subjects: [1, 2].map(id => ({ id, name: ['Matematika', 'IPA'][id - 1]!, code: ['MTK', 'IPA'][id - 1]!, color: 0, teaching: 'teacher', rooms: [] })),
  classes: [1, 2, 3].map(id => ({ id, name: `VII-${id}`, code: `VII${id}`, level: 'VII', bell: 1, room: null, site: null, teacher: null })),
  about: { school: '', city: '', firstDay: 1, load: 24, sample: false, priorities: { classGaps: 'veryImportant', teacherGaps: 'important', spread: 'important', even: 'important' } }, drafts: [], link: null, ...more,
})
