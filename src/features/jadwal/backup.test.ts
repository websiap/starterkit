import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { compile, placementsOf } from './rules'
import { change as changeIn } from './server'
import { createSolver } from './solver'
import { readDraft, readPublished, readState } from './store'
import { start } from './testing/app'

const inObject = <R>(name: string, callback: (storage: DurableObjectStorage) => R | Promise<R>) => runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => callback(state.storage))
/** All the app shows, read from a database. */
function everything({ sql }: Pick<DurableObjectStorage, 'sql'>) {
  const terms = readState(sql, null)!.terms.map(({ id }) => readState(sql, id)!)
  return { terms, drafts: terms.flatMap(({ drafts }) => drafts.map(({ id }) => readDraft(sql, id))), published: readPublished(sql) }
}

/**
 * The file is made for `sqlite3`, with foreign keys off. A Durable Object cannot turn them off, so here every table comes
 * before the rows. It also has its own transactions, and takes at most 100 KB at once.
 */
const statements = (dump: string) => (dump.match(/(?:'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*\n|[^;'"])+;/g) ?? []).map(text => text.replace(/^(\s*--[^\n]*\n)+/, '').trim()).filter(text => !/^(PRAGMA foreign_keys=OFF|BEGIN TRANSACTION|COMMIT);$/.test(text)).sort((a, b) => Number(b.startsWith('CREATE TABLE')) - Number(a.startsWith('CREATE TABLE')))

test('TC-36 a backup loaded into an empty database is the same school, and work goes on in it', async () => {
  const { state, change } = await start('yayasan'), solver = createSolver(compile(await state()), { seed: 1 })
  solver.run(20_000)
  const placements = placementsOf(solver.result()), left = compile(await state()).blocks.length - placements.length
  // Something in every table: sites, a name with quotes, an archived and a published timetable, a draft, another term.
  await change('useSites', {})
  const { subjects: [one, two] } = await state()
  await change('saveRule', { id: null, kind: 'apart', strict: false, subjects: [one!.id, two!.id], classes: [], teachers: [], edge: 'first', n: 0 })
  await change('addRoom', { name: `Ruang "A'; --"\\`, capacity: 1 })
  const first = (await change('addDraft', { placements })).result.id
  await change('publishDraft', { id: first, revision: 1, name: 'Jadwal', left, noTeacher: 0 })
  const second = (await change('copyDraft', { id: first })).result.id
  await change('publishDraft', { id: second, revision: 1, name: 'Jadwal', left, noTeacher: 0 })
  await change('copyDraft', { id: second })
  await change('addTerm', { name: 'Genap', copyFrom: (await state()).term })

  const { before, dump, empty } = await inObject('main', storage => {
    const tables = storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'jadwal_%'").toArray()
    return { before: everything(storage), dump: [...dumpChunks(storage.sql, { appName: 'RuangJadwal', username: 'owner', now: new Date() })].join(''), empty: tables.filter(({ name }) => !storage.sql.exec(`SELECT 1 FROM ${name} LIMIT 1`).toArray().length) }
  })
  expect(empty).toEqual([])
  expect(before.drafts.length).toBe(3)

  await inObject('restore', storage => storage.deleteAll())
  await inObject('restore', storage => {
    storage.transactionSync(() => {
      storage.sql.exec('PRAGMA defer_foreign_keys = ON')
      for (const statement of statements(dump)) storage.sql.exec(statement)
    })
    expect(everything(storage)).toEqual(before)
    expect(storage.sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
    // New records do not take the number of an old one, and a save of the board works.
    const known = Math.max(...before.terms.flatMap(({ classes }) => classes.map(({ id }) => id))), draft = before.drafts.at(0)!
    const added = changeIn(storage, 1, null, 'addLevel', { level: 'XII', naming: 'none', count: 1, bell: before.terms[0]!.bells[0]!.id })
    expect('error' in added ? added.error : added.state.classes!.at(-1)!.id).toBeGreaterThan(known)
    const open = readState(storage.sql, null)!.drafts.find(({ status }) => status === 'draft')!
    expect(changeIn(storage, 1, null, 'saveDraft', { id: open.id, revision: open.revision, placements: draft.placements.slice(1) })).toMatchObject({ result: { revision: open.revision + 1, clashes: 0 } })
  })
})
