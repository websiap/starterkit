import assert from 'node:assert/strict'
import { login } from './session.mjs'

const base = process.env.CMS_URL || 'http://127.0.0.1:5173'
const origin = new URL(base).origin
const cookie = await login(base)
const slug = `smoke-${crypto.randomUUID()}`
const post = { title: `Cerita ${slug}`, slug, content: 'Paragraf pertama.\n\n<script>alert("xss")</script>', status: 'draft' }
const ids = []
const categoryIds = []
async function request(path, method = 'GET', body, requestOrigin = origin) {
  return fetch(new URL(path, base), { method, headers: { Origin: requestOrigin, 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) })
}
async function categories() {
  const response = await request('/api/categories')
  assert.equal(response.status, 200)
  return response.json()
}
async function article(id) {
  const response = await request('/api/posts')
  assert.equal(response.status, 200)
  return (await response.json()).find((item) => item.id === id)
}
try {
  const category = { name: `Kategori ${slug}`, slug: `${slug}-category` }
  assert.equal((await request('/api/categories', 'POST', category, 'https://evil.example')).status, 403)
  for (const invalid of [null, {}, { ...category, name: ' ' }, { ...category, name: 'x'.repeat(81) }, { ...category, slug: '../bad' }, { ...category, slug: 'x'.repeat(161) }]) {
    assert.equal((await request('/api/categories', 'POST', invalid)).status, 400)
  }
  const createdCategory = await request('/api/categories', 'POST', { name: ` ${category.name} `, slug: ` ${category.slug} ` })
  assert.equal(createdCategory.status, 201)
  const savedCategory = await createdCategory.json()
  categoryIds.push(savedCategory.id)
  assert.deepEqual(savedCategory, { id: savedCategory.id, ...category, post_count: 0 })
  assert.equal((await request('/api/categories', 'POST', { ...category, name: `${category.name} duplicate` })).status, 409, 'category slug must be unique')
  assert.equal((await request('/api/categories', 'POST', { ...category, slug: `${category.slug}-duplicate` })).status, 409, 'category name must be unique')
  const secondResponse = await request('/api/categories', 'POST', { name: `Z ${slug}`, slug: `${slug}-second` })
  assert.equal(secondResponse.status, 201)
  const second = await secondResponse.json()
  categoryIds.push(second.id)
  const listed = await categories()
  assert.ok(listed.findIndex((item) => item.id === savedCategory.id) < listed.findIndex((item) => item.id === second.id), 'categories must be ordered by name')
  assert.equal((await request(`/api/categories/${second.id}`, 'PUT', category)).status, 409)
  assert.equal((await request(`/api/categories/${second.id}`, 'PUT', { ...category, name: '' })).status, 400)
  for (const id of ['0', '-1', '1.5', 'abc', '9007199254740992']) {
    assert.equal((await request(`/api/categories/${id}`, 'PUT', category)).status, 400)
    assert.equal((await request(`/api/categories/${id}`, 'DELETE')).status, 400)
  }
  const updatedCategory = { name: `${category.name} edited`, slug: `${category.slug}-edited` }
  const renamedCategory = await request(`/api/categories/${savedCategory.id}`, 'PUT', updatedCategory)
  assert.equal(renamedCategory.status, 200)
  assert.deepEqual(await renamedCategory.json(), { id: savedCategory.id, ...updatedCategory, post_count: 0 })

  assert.equal((await request('/api/posts', 'POST', post, 'https://evil.example')).status, 403)
  assert.equal((await request('/api/posts', 'POST', { ...post, title: ' ' })).status, 400)
  assert.equal((await request('/api/posts', 'POST', { ...post, slug: '../bad' })).status, 400)
  assert.equal((await request('/api/posts', 'POST', { ...post, status: 'hidden' })).status, 400)
  for (const category_id of [0, -1, 1.5, '1', false, {}, [], Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await request('/api/posts', 'POST', { ...post, category_id })).status, 400)
  }
  const created = await request('/api/posts', 'POST', post)
  assert.equal(created.status, 201)
  const saved = await created.json()
  ids.push(saved.id)
  assert.equal(saved.category_id, null, 'omitted category must default to null')
  const assigned = await request(`/api/posts/${saved.id}`, 'PUT', { ...post, category_id: savedCategory.id })
  assert.equal(assigned.status, 200)
  assert.equal((await assigned.json()).category_id, savedCategory.id)
  assert.equal((await categories()).find((item) => item.id === savedCategory.id).post_count, 1, 'counts must include drafts')
  assert.equal((await request(`/api/posts/${saved.id}`, 'PUT', { ...post, category_id: '1' })).status, 400)
  assert.equal((await article(saved.id)).category_id, savedCategory.id, 'invalid writes must leave assignment unchanged')
  assert.equal((await request(`/posts/${slug}`)).status, 404, 'draft must not be publicly readable')
  assert.ok(!(await (await request('/')).text()).includes(post.title), 'draft must not appear in SSR index')
  assert.equal((await request('/api/posts', 'POST', post)).status, 409, 'slug must be unique')
  const published = await request(`/api/posts/${saved.id}`, 'PUT', { ...post, status: 'published', category_id: savedCategory.id })
  assert.equal(published.status, 200)
  assert.equal((await categories()).find((item) => item.id === savedCategory.id).post_count, 1)
  const html = await (await request(`/posts/${slug}`)).text()
  assert.ok(html.includes(post.title), 'article must be in server HTML before JavaScript')
  assert.ok(html.includes('&lt;script&gt;'), 'content must be escaped')
  assert.ok(!html.includes('<script>alert('), 'stored content must not execute')
  assert.ok((await (await request('/')).text()).includes(post.title), 'published article must appear in SSR index')
  const renamed = { ...post, slug: `${slug}-edited`, title: `Updated ${slug}`, status: 'published', category_id: second.id }
  assert.equal((await request(`/api/posts/${saved.id}`, 'PUT', renamed)).status, 200)
  assert.equal((await categories()).find((item) => item.id === savedCategory.id).post_count, 0)
  assert.equal((await categories()).find((item) => item.id === second.id).post_count, 1, 'reassignment must move counts')
  assert.equal((await request(`/posts/${slug}`)).status, 404)
  assert.ok((await (await request(`/posts/${renamed.slug}`)).text()).includes(renamed.title))
  assert.equal((await request(`/api/categories/${second.id}`, 'DELETE')).status, 200)
  assert.equal((await request(`/api/categories/${second.id}`, 'DELETE')).status, 404)
  assert.equal((await request(`/api/categories/${second.id}`, 'PUT', category)).status, 404)
  assert.ok(!(await categories()).some((item) => item.id === second.id))
  const retained = await article(saved.id)
  assert.ok(retained, 'deleting a category must preserve its article')
  assert.equal(retained.category_id, null, 'deleting a category must clear the article assignment')
  assert.equal(retained.title, renamed.title)
  assert.equal((await request('/api/posts', 'POST', { ...post, slug: `${slug}-missing`, category_id: second.id })).status, 400)
  assert.equal((await request(`/api/posts/${saved.id}`, 'PUT', { ...renamed, category_id: second.id })).status, 400)
  assert.equal((await article(saved.id)).category_id, null)

  const assignedCreation = await request('/api/posts', 'POST', { ...post, slug: `${slug}-assigned`, category_id: savedCategory.id })
  assert.equal(assignedCreation.status, 201)
  const extra = await assignedCreation.json()
  ids.push(extra.id)
  assert.equal(extra.category_id, savedCategory.id)
  assert.equal((await categories()).find((item) => item.id === savedCategory.id).post_count, 1)
  assert.equal((await request(`/api/posts/${extra.id}`, 'PUT', { ...post, slug: extra.slug, category_id: null })).status, 200)
  assert.equal((await article(extra.id)).category_id, null, 'explicit null must clear assignment')
  assert.equal((await categories()).find((item) => item.id === savedCategory.id).post_count, 0)
  assert.equal((await request(`/api/posts/${saved.id}`, 'PUT', { ...renamed, status: 'draft', category_id: null })).status, 200)
  assert.equal((await request(`/posts/${renamed.slug}`)).status, 404, 'unpublish must immediately hide article')
  assert.equal((await request(`/api/posts/${saved.id}`, 'DELETE')).status, 200)
  assert.equal((await request(`/api/posts/${saved.id}`, 'DELETE')).status, 404)
  assert.equal((await request(`/api/posts/${saved.id}`, 'PUT', post)).status, 404)
  console.log('PASS: category CRUD/validation/counts/assignment/deletion, article CRUD, publication, SSR, escaping, unique slugs, same-origin writes.')
} finally {
  const cleanup = await Promise.allSettled([
    ...ids.map((id) => request(`/api/posts/${id}`, 'DELETE')),
    ...categoryIds.map((id) => request(`/api/categories/${id}`, 'DELETE')),
  ])
  const failed = cleanup.filter((result) => result.status === 'rejected' || ![200, 404].includes(result.value.status))
  assert.equal(failed.length, 0, 'smoke cleanup must delete only its own records successfully')
}
