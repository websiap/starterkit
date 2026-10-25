import assert from 'node:assert/strict'

export async function login(base) {
  const username = process.env.CMS_USERNAME
  const password = process.env.CMS_PASSWORD
  assert.ok(username && password, 'Set CMS_USERNAME and CMS_PASSWORD for an active account with a permanent password.')
  const response = await fetch(new URL('/api/auth/login', base), { method: 'POST', headers: { Origin: new URL(base).origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(response.status, 200, await response.clone().text())
  return response.headers.get('set-cookie').split(';')[0]
}
