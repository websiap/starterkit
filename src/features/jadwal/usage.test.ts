// The Free Plan of Cloudflare: 5 million rows read and 100,000 written a day, for the whole account. Over it, the app
// stops until the next day. These are the limits for a school of 40 classes; raise one only with the day in mind.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import type { Change, Input } from './contract'
import { compile, open } from './rules'
import { change } from './server'
import { forgetPublished, readDraft, readPublished, readState } from './store'
import { start } from './testing/app'
import { fill } from './testing/fill'
import { makeSchool } from './testing/school'

test('TC-37 a page and a change of a school with 40 classes read and write few rows', async () => {
  await start()
  const { school, solution } = makeSchool({ seed: 1, classes: 40, teachers: 80, fill: 0.9, bells: 2, labs: 4, pairs: 5 })
  const used = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => {
    const { sql } = storage, exec = sql.exec.bind(sql), used: Record<string, { read: number; written: number }> = {}
    const measure = <R>(what: string, run: () => R): R => {
      const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
      Object.defineProperty(sql, 'exec', { configurable: true, value: (query: string, ...params: SqlStorageValue[]) => { const cursor = exec(query, ...params); cursors.push(cursor); return cursor } })
      try { return run() } finally {
        Reflect.deleteProperty(sql, 'exec')
        used[what] = { read: cursors.reduce((n, { rowsRead }) => n + rowsRead, 0), written: cursors.reduce((n, { rowsWritten }) => n + rowsWritten, 0) }
      }
    }
    const run = <C extends Change>(name: C, input: Input<C>, what: string = name) => {
      const answer = measure(what, () => change(storage, 1, null, name, input))
      if ('error' in answer) throw new Error(`${name}: ${answer.error}`)
      return answer
    }
    storage.transactionSync(() => fill(sql, 1, school))
    const { lessons: [lesson], classes } = readState(sql, null)!
    run('setLessonTeacher', { id: lesson!.id, teacher: lesson!.teachers[0]! })
    const state = measure('page', () => readState(sql, null))!
    expect([state.classes.length, open(compile(state), solution).at.every(at => at >= 0)]).toEqual([40, true])
    const { id } = run('addDraft', { placements: solution }).result
    measure('draft', () => readDraft(sql, id))
    run('saveDraft', { id, revision: 1, placements: solution })
    run('publishDraft', { id, revision: 2, name: 'Jadwal', left: 0, noTeacher: 0 })
    forgetPublished(sql)
    measure('first visit', () => readPublished(sql))
    run('setHours', { subject: 5, classes: classes.map(({ id }) => id), blocks: [2, 1] })
    run('addTerm', { name: 'Genap', copyFrom: 1 })
    // Someone who left, and is still in the timetable of the other term.
    sql.exec('UPDATE jadwal_teachers SET active = 0 WHERE id = 1')
    measure('page with an old teacher', () => readState(sql, null))
    return used
  })
  for (const what of ['page', 'draft', 'saveDraft', 'publishDraft', 'first visit', 'setHours', 'page with an old teacher']) expect(used[what]!.read, what).toBeLessThan(700)
  expect(used.saveDraft!.written).toBe(1)
  expect(used.setHours!.written).toBeLessThan(200)
  expect(used.addTerm!.written).toBeLessThan(7000)
})
