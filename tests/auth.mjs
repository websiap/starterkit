import assert from 'node:assert/strict'
const base = process.env.CMS_URL || 'http://127.0.0.1:5173'
const origin = new URL(base).origin
const password = 'Initial-password-123!'
async function call(path, method = 'GET', body, cookie = '') {
  return fetch(base + path, { method, redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie, ...(body?.username === 'missing-account' ? { 'CF-Connecting-IP': '192.0.2.10' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
}
const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0] ?? ''
assert.equal((await (await call('/api/auth/me')).json()).setup, true, 'Run against an isolated empty database, never existing users.')
assert.equal((await call('/admin')).headers.get('location'), '/admin/register')
assert.equal((await call('/api/posts')).status, 401)
const attempts = await Promise.all(['owner', 'otherowner'].map(username => call('/api/auth/register', 'POST', { username, password })))
assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409])
const winner = attempts.find(r => r.status === 200)
const owner = (await winner.json()).user
let admin = cookieOf(winner)
assert.equal(owner.role, 'admin')
assert.equal((await call('/api/auth/register', 'POST', { username: 'intruder', password })).status, 409)
assert.equal((await call('/admin/register')).headers.get('location'), '/admin/login')
assert.equal((await call('/api/users/' + owner.id, 'PUT', { active: false }, admin)).status, 409)
assert.equal((await call('/api/users/' + owner.id, 'PUT', { role: 'editor' }, admin)).status, 409)
const created = await call('/api/users', 'POST', { username: 'editor', password, role: 'editor' }, admin)
assert.equal(created.status, 201)
const editorId = (await created.json()).user.id
const initial = await call('/api/auth/login', 'POST', { username: 'editor', password })
let editor = cookieOf(initial)
assert.equal((await call('/api/posts', 'GET', undefined, editor)).status, 403)
assert.equal((await call('/admin', 'GET', undefined, editor)).headers.get('location'), '/admin/password')
assert.equal((await call('/api/auth/password', 'POST', { currentPassword: password, newPassword: 'Permanent-editor-123!' }, editor)).status, 200)
assert.equal((await call('/api/posts', 'GET', undefined, editor)).status, 401)
editor = cookieOf(await call('/api/auth/login', 'POST', { username: 'editor', password: 'Permanent-editor-123!' }))
assert.equal((await call('/api/posts', 'GET', undefined, editor)).status, 200)
assert.equal((await call('/api/users', 'GET', undefined, editor)).status, 403)
const post = await call('/api/posts', 'POST', { title: 'Editor publish', slug: 'auth-editor-check', content: 'Visible to public.', status: 'published' }, editor)
assert.equal(post.status, 201)
const postId = (await post.json()).id
assert.equal((await call('/posts/auth-editor-check')).status, 200)
assert.equal((await call('/api/posts/' + postId, 'DELETE', undefined, editor)).status, 200)
assert.equal((await call('/api/users/' + editorId, 'PUT', { active: false }, admin)).status, 200)
assert.equal((await call('/api/posts', 'GET', undefined, editor)).status, 401)
assert.equal((await call('/api/users/' + editorId, 'PUT', { active: true, password: 'Reset-editor-123!' }, admin)).status, 200)
assert.equal((await call('/api/auth/logout', 'POST', undefined, admin)).status, 200)
assert.equal((await call('/api/users', 'GET', undefined, admin)).status, 401)
assert.equal((await call('/')).status, 200)
for (let i = 0; i < 6; i++) {
  const response = await call('/api/auth/login', 'POST', { username: 'missing-account', password: 'Wrong-password-123!' })
  if (i === 5) assert.equal(response.status, 429)
}
console.log(`PASS: atomic setup, registration closure, last-admin guard, forced password change, session revocation, editor content/admin boundary, disable/reset/logout, throttling. Admin username: ${owner.username}`)
