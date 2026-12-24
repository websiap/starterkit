// TC-34: a backup of an app in use, loaded into an empty database, holds the same records, without logins.
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { readBank } from './banks'
import { resultsPage, reviewAttempt } from './results'
import { examPage } from './schedule'
import { Browser, db, inDb, makeSession, ok, setup } from './testing'

const SHORT = ['ujian_logins', 'ujian_login_failures']
const inCopy = <T>(run: (state: DurableObjectState) => T | Promise<T>) => runInDurableObject(env.DB.get(env.DB.idFromName('ujian-restore')), (_, state) => run(state))
const tables = (sql: SqlStorage) => sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ujian_%' ORDER BY name").toArray().map(row => row.name)
const rows = (sql: SqlStorage) => Object.fromEntries(tables(sql).map(name => [name, [...sql.exec(`SELECT * FROM "${name}"`).raw()].map(row => JSON.stringify(row)).sort()]))

it('restores banks, files, exams, and attempts, and no logins', async () => {
  const it = await setup({ settings: { mixQuestions: false, mixOptions: false } }), { admin: { id: admin }, exam, bank } = it
  const passage = ok(await db().ujianPassageSave(admin, bank, { title: 'Bacaan', body: 'Isi "kutip"; \'satu\'\nbaris dua — é' })).id
  await inDb(({ storage: { sql } }) => sql.exec("INSERT INTO ujian_files (id, key, kind, type, size, owner_id) VALUES ('berkas', 'gambar/berkas', 'image', 'image/png', 64, ?)", admin))
  const picture = ok(await db().ujianQuestionSave(admin, bank, { type: 'essay', body: '![](file:berkas) Apa ini?', points: 2, passage_id: passage, tags: ['mudah'], content: { rubric: '' } })).id
  const draft = ok(await db().ujianExamCreate(admin, { title: 'Draf' })).id
  ok(await db().ujianExamAdd(admin, draft, [picture]))
  const second = ok(await db().ujianExamCreate(admin, { title: 'Bacaan' })).id
  ok(await db().ujianExamAdd(admin, second, [picture])); ok(await db().ujianExamPublish(admin, second))
  const group = ok(await db().ujianGroupSave(admin, { name: 'X IPA 1' })).id, one = ok(await db().ujianParticipantCreate(admin, { number: '1', name: 'Budi', group_id: group })), two = ok(await db().ujianParticipantCreate(admin, { number: '2', name: 'Dewi' }))
  const session = await makeSession(admin, exam, { entry: 'registered', groups: [group], participants: [two.id], proctors: [admin] })
  const budi = new Browser(), dewi = new Browser()
  await budi.login('1', one.pin); await dewi.login('2', two.pin); await new Browser().login('2', '000000')
  const done = await budi.begin(session.code), running = await dewi.begin(session.code), questions = (await budi.read(done)).paper!.questions, essay = questions.at(-1)!.id
  await dewi.save(running, 1, { [questions[0]!.id]: 1 }, { violation: 'hidden' })
  await budi.submit(done, 1, { [questions[0]!.id]: 1, [essay]: 'Daun\nmemakai "cahaya"' })
  ok(await db().ujianEssayGrade(admin, exam, essay, [{ attempt: done, points: 2.75 }]))
  ok(await db().ujianPause(admin, session.id)); ok(await db().ujianResume(admin, session.id))

  const look = ({ storage: { sql } }: DurableObjectState) => ({ results: resultsPage(sql, admin, exam), review: reviewAttempt(sql, admin, exam, done), bank: readBank(sql, admin, bank), draft: examPage(sql, admin, draft) })
  const before = await inDb(({ storage: { sql } }) => rows(sql)), seen = await inDb(look)
  for (const [name, held] of Object.entries(before)) expect(held.length, name).toBeGreaterThan(0)
  const chunks = await inDb(({ storage: { sql } }) => [...dumpChunks(sql, { appName: 'RuangUjian', username: 'owner', now: new Date(), chunkRows: 10 })])
  await inCopy(({ storage }) => storage.deleteAll())
  await inCopy(({ storage }) => storage.transactionSync(() => {
    storage.sql.exec('PRAGMA defer_foreign_keys = ON')
    const first = (chunk: string) => chunk.startsWith('CREATE TABLE')
    for (const chunk of [...chunks.filter(first), ...chunks.filter(chunk => !first(chunk))]) {
      const body = chunk.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
      if (body.replace(/^--.*$/gm, '').trim()) storage.sql.exec(body)
    }
  }))
  expect(await inCopy(({ storage: { sql } }) => rows(sql))).toEqual({ ...before, ...Object.fromEntries(SHORT.map(name => [name, []])) })
  expect(await inCopy(({ storage: { sql } }) => sql.exec('PRAGMA foreign_key_check').toArray())).toEqual([])
  expect(await inCopy(look)).toEqual(seen)
})
