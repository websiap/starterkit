import { expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { MESSAGES } from './contract'
import { QUESTION, api, community, expectCountsRight, person, refused } from './test-helpers'

const untagged = { ...QUESTION, tags: [] }

it('takes a member’s question without a tag while the community has none (TC-31)', async () => {
  const { admin } = await community()
  const budi = await person(admin, 'budi', { approved: false }), sari = await person(admin, 'sari')
  const tags = async () => (await (await call('/api/admin/urunjawab/summary', { cookie: admin })).json<{ tags: boolean }>()).tags
  // Making tags stays with those who may.
  for (const who of [budi, sari]) refused(await api(who, 'POST', 'questions', QUESTION), 400, 'Tag "Tanggal" belum ada. Pilih tag yang tersedia.')
  const first = await api(budi, 'POST', 'questions', untagged)
  expect(first).toMatchObject({ status: 201, body: { status: 'pending' } })
  await api(admin, 'POST', `mod/posts/${first.body.id}/approve`)
  const path = `/t/${first.body.id}/${first.body.slug}`
  for (const page of ['/', path, '/tag']) expect((await call(page)).status).toBe(200)
  // Its author may still correct it.
  const own = (await api(budi, 'GET', `posts/${first.body.id}`)).body
  expect((await api(budi, 'PUT', `posts/${first.body.id}`, { ...own, body: 'Isi yang diperbaiki oleh penulisnya.' })).status).toBe(200)
  expect(await tags()).toBe(false)

  // A moderator makes the first tag by editing that question; from then on a question needs one.
  const loaded = (await api(admin, 'GET', `posts/${first.body.id}`)).body
  expect((await api(admin, 'PUT', `posts/${first.body.id}`, { ...loaded, tags: ['Tanggal'] })).status).toBe(200)
  expect(await tags()).toBe(true)
  refused(await api(sari, 'POST', 'questions', untagged), 400, MESSAGES.tags)
  expect((await api(sari, 'POST', 'questions', QUESTION)).status).toBe(201)
  await expectCountsRight()
})
