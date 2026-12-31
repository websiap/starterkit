// A school on the real server for tests: opened as an admin, with ways to change and read it.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect } from 'vitest'
import { bootstrapAdmin, call } from '../../../../tests/helpers'
import type { Answer, Change, Input, SampleId, State } from '../contract'
import { lessonsInTables, readLessons } from '../store'

/** A school after the first run, empty or with a sample. */
export async function start(sample: SampleId | null = null) {
  const { cookie } = await bootstrapAdmin()
  const post = (name: string, input: unknown, term: number | null = null) => call(`/api/admin/jadwal/${name}`, { method: 'POST', cookie, body: { term, input } })
  const change = async <C extends Change>(name: C, input: Input<C>, term?: number): Promise<Answer<C>> => {
    const response = await post(name, input, term), body = await response.json<Answer<C> & { error?: string }>()
    if (response.status !== 200) throw new Error(body.error)
    return body
  }
  const state = async (term?: number) => {
    // What is kept in the row of a term is always what its tables have.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage: { sql } }) => {
      for (const { id } of sql.exec<{ id: number }>('SELECT id FROM jadwal_terms').toArray()) expect(readLessons(sql, id)).toEqual(lessonsInTables(sql, id))
    })
    return (await call(`/api/admin/jadwal${term ? `?term=${term}` : ''}`, { cookie })).json<State>()
  }
  await change('start', { school: 'Sekolah Contoh', city: 'Bandung', firstDay: 1, term: '2026/2027 Ganjil', sample })
  return { cookie, post, change, state }
}
