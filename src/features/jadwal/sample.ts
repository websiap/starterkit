// The sample school: two levels of three grades with their own bell patterns. All names are invented.
import { daysOf, type Break } from './bells'
import type { Mark } from './rules'
import type { Data } from './store'

const pause = (after: number): Break => ({ after, minutes: 20, label: 'Istirahat' })
const BELLS = [{ name: 'SMP', minutes: 40, breaks: [pause(3), pause(6)] }, { name: 'SMA', minutes: 45, breaks: [pause(4), pause(6)] }]
/** Name and the pattern above. */
const CLASSES: [string, number][] = [['VII-A', 0], ['VII-B', 0], ['VIII-A', 0], ['VIII-B', 0], ['X-A', 1], ['X-B', 1]]
const ROOMS: [string, number][] = [['Lab IPA', 1], ['Lab Komputer', 1], ['Lapangan', 2]]
const SUBJECTS = [['Matematika', 'MTK'], ['B. Indonesia', 'BIN'], ['B. Inggris', 'BIG'], ['IPA', 'IPA'], ['IPS', 'IPS'], ['PAI', 'PAI'], ['PPKn', 'PKN'], ['PJOK', 'PJK'], ['Seni Budaya', 'SBD'], ['Informatika', 'INF'], ['B. Arab', 'ARB'], ['Tahfiz', 'THF'], ['Fisika', 'FIS'], ['Kimia', 'KIM'], ['Biologi', 'BIO'], ['Sejarah', 'SEJ']]
const off = (day: number): Mark => ({ day, start: 0, end: 1440, mark: 'no' })
/** Name, code, the times they cannot, and a load of their own. */
const TEACHERS: [string, string, Mark[]?, number?][] = [
  ['Fauzan Hakim', 'FZH'], ['Ratna Dewi', 'RTD'], ['Salsabila Nur', 'SLN'], ['Teguh Pratama', 'TGP'], ['Wulan Sari', 'WLS', [off(3)]], ['Bagus Wicaksono', 'BGW', [off(6)]], ['Hendra Kusuma', 'HDK', [off(1)]],
  ['Laila Rahma', 'LLR'], ['Yusuf Ramadhan', 'YSR'], ['Dimas Aryo', 'DMA', [off(2), off(5), off(6)]], ['Rizky Maulana', 'RZM'], ['Nadia Putri', 'NDP', [off(5)]], ['Hasan Basri', 'HSB'], ['Umar Said', 'UMS', undefined, 30],
]
/** Subject, teacher, classes, blocks, and rooms, counted from 1. Classes in an inner list have the lesson together. */
const LESSONS: [number, number, (number | number[])[], number[], number[]?][] = [
  [1, 1, [1, 2, 3, 4], [2, 2, 1]], [1, 2, [5, 6], [2, 2, 1]], [2, 3, [1, 2, 3, 4], [2, 2, 1]], [2, 4, [5, 6], [2, 2]], [3, 5, [1, 2, 3, 4], [2, 2]], [3, 5, [5, 6], [2, 1]],
  [4, 6, [1, 2, 3, 4], [2, 2], [1]], [5, 8, [1, 2, 3, 4], [2, 2]], [6, 9, [1, 2, 3, 4, 5, 6], [2, 1]], [7, 10, [1, 2, 3, 4, 5, 6], [2]], [8, 11, [[1, 2], [3, 4], [5, 6]], [2], [3]],
  [9, 4, [1, 2, 3, 4], [2]], [10, 12, [1, 2, 3, 4, 5, 6], [2], [2]], [11, 13, [1, 2, 3, 4, 5, 6], [2, 2]], [12, 14, [1, 2, 3, 4], [1, 1, 1, 1, 1]], [12, 14, [5, 6], [1, 1, 1, 1]],
  [13, 7, [5, 6], [2, 2]], [14, 7, [5, 6], [2, 2]], [15, 6, [5, 6], [2, 2], [1]], [16, 8, [5, 6], [2]],
]

export function fillSample(data: Data) {
  const bells = BELLS.map(({ name, minutes, breaks }) => data.rows<{ id: number }>('INSERT INTO jadwal_bells (name, days) VALUES (?, ?) RETURNING id', name, JSON.stringify(daysOf({ start: 420, minutes, counts: [8, 8, 8, 8, 5, 8, 0], breaks, own: {} })))[0]!.id)
  const rooms = ROOMS.map(([name, capacity]) => data.add('room', name, { capacity }))
  const roomsOf = (subject: number) => LESSONS.find(lesson => lesson[0] === subject)?.[4]?.map(room => rooms[room - 1]!) ?? []
  const subjects = SUBJECTS.map(([name, code], i) => data.add('subject', name!, { color: i % 12, rooms: JSON.stringify(roomsOf(i + 1)) }, code))
  const classes = CLASSES.map(([name, bell]) => data.add('class', name, { level: name.split('-')[0]!, bell_id: bells[bell]! }))
  const teachers = TEACHERS.map(([name, code, marks, load = null], i) => {
    const id = data.add('teacher', name, { load }, code)
    data.setTeacherSubjects(id, [...new Set(LESSONS.filter(lesson => lesson[1] === i + 1).map(lesson => subjects[lesson[0] - 1]!))])
    if (marks) data.run("INSERT INTO jadwal_times VALUES (?, 'teacher', ?, ?)", data.term, id, JSON.stringify(marks))
    return id
  })
  for (const [subject, teacher, groups, blocks] of LESSONS) for (const group of groups) data.newLesson(subjects[subject - 1]!, [group].flat().map(n => classes[n - 1]!), blocks, { teachers: [teachers[teacher - 1]!] })
}
