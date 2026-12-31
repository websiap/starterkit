// Puts a school of `makeSchool` into the database, to measure and test at full size.
import { codeFor } from '../data'
import type { School } from '../rules'

export function fill(sql: SqlStorage, term: number, school: School) {
  const add = (table: string, row: Record<string, SqlStorageValue>) => sql.exec(`INSERT INTO jadwal_${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row))
  const coded = <T extends { name: string }>(list: T[]) => { const used: string[] = []; return list.map(item => { const code = codeFor(item.name, used); used.push(code); return { ...item, code } }) }
  sql.exec('DELETE FROM jadwal_bells')
  for (const { id, days } of school.bells) add('bells', { id, name: `Pola ${id}`, days: JSON.stringify(days) })
  for (const { id, name } of school.sites) add('sites', { id, name })
  for (const { id, name, code } of coded(school.subjects)) add('subjects', { id, name, code })
  for (const { id, name, code, capacity, site } of coded(school.rooms)) add('rooms', { id, name, code, capacity, site_id: site })
  for (const { id, name, code, maxPerDay } of coded(school.teachers)) {
    add('teachers', { id, name, code, max_per_day: maxPerDay })
    for (const subject of new Set(school.lessons.filter(lesson => lesson.teachers.includes(id)).map(lesson => lesson.subject))) add('teacher_subjects', { teacher_id: id, subject_id: subject })
  }
  for (const { id, name, code, bell, room, site } of coded(school.classes)) add('classes', { id, name, code, bell_id: bell, room_id: room, site_id: site })
  for (const { kind, id, marks } of school.times) add('times', { term_id: term, owner_kind: kind, owner_id: id, marks: JSON.stringify(marks) })
  for (const { id, ...rule } of school.rules) add('rules', { id, term_id: term, rule: JSON.stringify(rule) })
  for (const { id, subject, blocks, acrossBreak, allRooms, fixed, classes, teachers, rooms } of school.lessons) {
    add('lessons', { id, term_id: term, subject_id: subject, blocks: JSON.stringify(blocks), across_break: Number(acrossBreak), all_rooms: Number(allRooms), fixed: JSON.stringify(fixed) })
    for (const [kind, column, ids] of [['classes', 'class_id', classes], ['teachers', 'teacher_id', teachers], ['rooms', 'room_id', rooms]] as const) for (const other of ids) add(`lesson_${kind}`, { lesson_id: id, [column]: other })
  }
}
