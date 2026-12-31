import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { WIDE, tablePages, weekOf, withLessons } from './app/print/pages'
import { sheetsOf } from './app/export/sheets'
import { sheetNames, xlsxFile } from './app/export/xlsx-write'
import { NEW_BELL, daysOf } from './bells'
import { periodsOf } from './data'
import { compile, open, type Placement } from './rules'
import { bell, lesson, school, teacher } from './testing/state'

const at = (lesson: number, day: number, period: number, more: Partial<Placement> = {}): Placement => ({ lesson, block: 0, length: 1, day, period, room: null, locked: false, ...more })
const late = { id: 2, name: 'Siang', days: daysOf({ ...NEW_BELL, start: 780, counts: [4, 4, 0, 0, 0, 0, 0] }) }
/** Two classes together, a class alone, a class in the afternoon, and a lesson without a place. */
function sample() {
  const state = school({ bells: [bell, late], rooms: [{ id: 9, name: 'Lab', code: 'L', capacity: 1, site: null }], teachers: [teacher(1), teacher(2)],
    lessons: [lesson(1, [2], { classes: [1, 2], teachers: [1] }), lesson(2, [1], { rooms: [9], teachers: [2], subject: 2 }), lesson(3, [1], { classes: [3], teachers: [1] }), lesson(4, [3], { classes: [2] })] })
  state.classes[2]!.bell = 2
  return { state, timetable: open(compile(state), [at(1, 1, 4, { length: 2 }), at(2, 1, 1, { room: 9 }), at(3, 1, 2)]) }
}

test('TC-26 the list has one row per placed lesson period and class', () => {
  const { state, timetable } = sample(), [list] = sheetsOf(state, timetable)
  expect(list!.rows.slice(1, 3)).toEqual([['Senin', 1, '07.00', '07.40', 'VII-1', 'IPA', 'Guru 2', 'Lab'], ['Senin', 4, '09.00', '09.40', 'VII-1', 'Matematika', 'Guru 1', '']])
  // The one with two periods and two classes makes four rows; the one without a place none.
  expect(list!.rows.slice(1).map(([, period, start, , name]) => `${name} ${period} ${start}`)).toEqual(['VII-1 1 07.00', 'VII-1 4 09.00', 'VII-2 4 09.00', 'VII-1 5 10.00', 'VII-2 5 10.00', 'VII-3 2 13.40'])
})

test('a class and a teacher have a week, with the periods of every pattern they are in', () => {
  const { state, timetable } = sample(), sheets = sheetsOf(state, timetable)
  expect(sheets.map(({ name }) => name)).toEqual(['Daftar', 'VII-1', 'VII-2', 'VII-3', 'Guru 1', 'Guru 2'])
  const one = sheets[1]!, both = sheets[4]!
  expect(one.rows.slice(0, 2)).toEqual([['Jam', 'Waktu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], [1, '07.00–07.40', 'IPA\nGuru 2\nLab', null, null, null, null, null]])
  expect(both.rows[0]!.slice(0, 4)).toEqual(['Pola jam', 'Jam', 'Waktu', 'Senin'])
  expect(both.rows.filter(row => row[3]).slice(1).map(row => row.slice(0, 4))).toEqual([['Umum', 4, '09.00–09.40', 'Matematika\nVII-1 + VII-2'], ['Umum', 5, '10.00–10.40', 'Matematika\nVII-1 + VII-2'], ['Siang', 2, '13.40–14.20', 'Matematika\nVII-3']])
})

test('the file is a workbook, and names and text cannot break it', () => {
  expect(sheetNames(['VII/A', 'vii a', 'x'.repeat(40), 'x'.repeat(40), "'", 'Daftar'])).toEqual(['VII A', 'vii a (2)', 'x'.repeat(31), `${'x'.repeat(27)} (2)`, 'Lembar', 'Daftar'])
  const files = unzipSync(xlsxFile([{ name: 'A & B', widths: [10, 10], filter: true, rows: [['Mapel', 'Jam'], ['=1+1', 2], ['<b>\u0001"', null]] }])), sheet = strFromU8(files['xl/worksheets/sheet1.xml']!)
  expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="A &#38; B"')
  expect(sheet).toContain(">'=1+1<")
  expect(sheet).toContain('>&#60;b&#62;&#34;<')
  expect(sheet).toContain('<autoFilter ref="A1:B3"/>')
})

test('a page has only the days and hours in use', () => {
  const { state, timetable } = sample()
  expect(withLessons(state, timetable, 'room').map(({ name }) => name)).toEqual(['Lab'])
  expect(weekOf(state, timetable, 'class', 3)).toMatchObject({ days: [1, 2], from: 780, to: 940, bell: { id: 2 } })
  expect(weekOf(state, timetable, 'teacher', 1)).toMatchObject({ days: [1, 2, 3, 4, 5, 6], from: 420, bell: null })
})

test('every class and period is once in the large table, and each page fits', () => {
  for (const [classes, days, counts] of [[6, 6, 8], [40, 6, 8], [40, 5, 10], [100, 7, 12], [30, 6, 24]] as const) {
    const own = { ...bell, days: daysOf({ ...NEW_BELL, minutes: 30, counts: Array.from({ length: 7 }, (_, i) => (i < days ? counts : 0)) }) }
    const state = school({ bells: [own, { ...own, id: 2 }] })
    state.classes = Array.from({ length: classes }, (_, i) => ({ ...state.classes[0]!, id: i + 1, name: `${i}`, code: `${i}`, bell: i % 3 ? 1 : 2 }))
    state.lessons = state.classes.map(({ id }) => lesson(id, [1], { classes: [id] }))
    const pages = tablePages(state, open(compile(state), state.lessons.map(({ id }) => at(id, 1, 1)))), seen = pages.flatMap(({ days, sections }) => sections.flatMap(section => section.classes.flatMap(({ id }) => days.map(day => `${id} ${day}`))))
    expect([seen.length, new Set(seen).size]).toEqual([classes * days, classes * days])
    for (const page of pages) {
      expect(page.period).toBeGreaterThanOrEqual(WIDE.period)
      expect(WIDE.name + page.days.reduce((n, day) => n + periodsOf(own, day).length, 0) * page.period).toBeLessThanOrEqual(WIDE.width + 0.01)
      expect(WIDE.top + page.sections.reduce((h, section) => h + WIDE.head + section.classes.length * WIDE.row, 0)).toBeLessThanOrEqual(WIDE.height)
    }
  }
})
