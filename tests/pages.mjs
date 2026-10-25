import assert from 'node:assert/strict'
import { login } from './session.mjs'
const base = process.env.CMS_URL || 'http://127.0.0.1:5173'
const cookie = await login(base)
const prefix = `page-${Date.now()}`
const ids = []
const input = (slug, parent_id = null, status = 'published') => ({ title: slug, slug, content: '<script>unsafe()</script>\nPlain text.', parent_id, status })
async function api(path = '', method = 'GET', body) {
  return fetch(base + '/api/pages' + path, { method, headers: { Cookie: cookie, Origin: new URL(base).origin, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}
async function create(data) { const r = await api('', 'POST', data); assert.equal(r.status, 201, await r.clone().text()); const page = await r.json(); ids.push(page.id); return page }
async function update(page, data) { const r = await api('/' + page.id, 'PUT', data); assert.equal(r.status, 200, await r.clone().text()); return r.json() }
const status = async path => (await fetch(base + path)).status
try {
  assert.equal((await fetch(base + '/api/pages')).status, 401)
  const parent = await create({ ...input(prefix), title: 'About & company' })
  const child = await create(input('history', parent.id))
  const grandchild = await create(input('early', child.id))
  const other = await create(input(prefix + '-other'))
  await create(input('history', other.id))
  assert.equal(child.path, `/${prefix}/history`)
  const html = await (await fetch(base + grandchild.path)).text()
  assert.ok(html.includes('&lt;script&gt;unsafe()&lt;/script&gt;'))
  const breadcrumb = html.match(/<nav[^>]*aria-label="Breadcrumb"[^>]*>(.*?)<\/nav>/s)?.[1]
  assert.ok(breadcrumb)
  assert.deepEqual([...breadcrumb.matchAll(/href="([^"]*)"/g)].map(match => match[1]), ['/', parent.path, child.path])
  assert.ok(breadcrumb.includes('About &amp; company'))
  assert.match(breadcrumb, /aria-current="page">early<\/span>/)
  assert.equal((await api('', 'POST', input(prefix))).status, 409)
  assert.equal((await api('', 'POST', input('history', parent.id))).status, 409)
  assert.equal((await api('/' + parent.id, 'PUT', input(prefix, grandchild.id))).status, 409)
  assert.equal((await api('/' + parent.id, 'DELETE')).status, 409)
  for (const slug of ['admin', 'api', 'posts', 'assets', 'src']) assert.equal((await api('', 'POST', input(slug))).status, 409)
  await update(parent, input(prefix, null, 'draft'))
  assert.equal(await status(child.path), 404)
  const listed = await (await api()).json()
  assert.equal(listed.find(p => p.id === child.id).status, 'published')
  assert.equal(listed.find(p => p.id === child.id).effective_published, false)
  await update(parent, input(prefix + '-renamed'))
  assert.equal(await status(child.path), 404)
  assert.equal(await status(`/${prefix}-renamed/history/early`), 200)
  await update(child, input('moved', other.id))
  assert.equal(await status(`/${prefix}-renamed/history/early`), 404)
  assert.equal(await status(`/${prefix}-other/moved/early`), 200)
  const movedHtml = await (await fetch(base + `/${prefix}-other/moved/early`)).text()
  const movedBreadcrumb = movedHtml.match(/<nav[^>]*aria-label="Breadcrumb"[^>]*>(.*?)<\/nav>/s)?.[1]
  assert.deepEqual([...movedBreadcrumb.matchAll(/href="([^"]*)"/g)].map(match => match[1]), ['/', other.path, `${other.path}/moved`])
  assert.equal(await status('/'), 200)
  console.log('PASS: authenticated page CRUD, hierarchy, sibling uniqueness, cycle/parent deletion guards, reserved paths, inherited publication, renamed/moved descendants, escaped SSR.')
} finally {
  const remaining = (await (await api()).json()).filter(page => ids.includes(page.id)).sort((a, b) => b.path.split('/').length - a.path.split('/').length)
  for (const page of remaining) { const r = await api('/' + page.id, 'DELETE'); assert.equal(r.status, 200, await r.text()) }
}
