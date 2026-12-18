import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

describe('Memokit operations and personal API', () => {
  it('exports/imports portability data and skips duplicates/tombstones (TC-14)', async () => {
    const { cookie } = await bootstrapAdmin('ops-import')
    const spaceResponse = await call('/api/memokit/spaces', { method: 'POST', cookie, body: { slug: 'portable', title: 'Portable' } })
    const space = await spaceResponse.json<{ id: number }>()
    const first = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Portable fact', space_id: space.id } })
    const firstMemory = await first.json<{ id: number }>()
    const second = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Portable decision', space_id: space.id, memory_type: 'decision' } })
    const secondMemory = await second.json<{ id: number }>()
    const third = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Portable note', space_id: space.id } })
    const thirdMemory = await third.json<{ id: number }>()
    await call('/api/memokit/docs', { method: 'POST', cookie, body: { slug: 'portable-doc', title: 'Portable doc', content: 'Knowledge' } })
    expect((await call('/api/memokit/edges', { method: 'POST', cookie, body: { from_id: firstMemory.id, to_id: secondMemory.id, relation: 'references' } })).status).toBe(201)
    await call(`/api/memokit/memories/${thirdMemory.id}?reason=wrong`, { method: 'DELETE', cookie })
    const jsonl = await (await call('/api/memokit/export', { cookie })).text()
    for (const type of ['space', 'memory', 'document', 'edge', 'tombstone']) expect(jsonl).toContain(`"type":"${type}"`)
    const imported = await call('/api/memokit/import', { method: 'POST', cookie, body: { jsonl } })
    expect(await imported.json()).toMatchObject({ imported: 0, skipped: 6 })
    const other = await accountSession(cookie)
    const restore = await call('/api/memokit/import', { method: 'POST', cookie: other, body: { jsonl } })
    expect(await restore.json()).toMatchObject({ imported: 6, skipped: 0 })
    const graph = await (await call('/api/memokit/edges', { cookie: other })).json()
    expect(graph).toMatchObject({ edges: [{ from_content: 'Portable fact', to_content: 'Portable decision' }] })
    expect(await (await call('/api/memokit/docs/portable-doc', { cookie: other })).json()).toMatchObject({ content: 'Knowledge' })
    const blocked = JSON.stringify({ type: 'memory', data: { content: 'Portable NOTE!' } })
    const batch = JSON.stringify({ type: 'memory', data: { content: 'Not committed' } }) + '\n' + blocked
    expect((await call('/api/memokit/import', { method: 'POST', cookie: other, body: { jsonl: batch } })).status).toBe(409)
    expect(await (await call('/api/memokit/stats', { cookie: other })).json()).toMatchObject({ memories: 2, tombstones: 1, spaces: 1 })
    const masked = JSON.stringify({ type: 'memory', data: { content: 'PASSWORD=not-real' } })
    expect(await (await call('/api/memokit/import', { method: 'POST', cookie: other, body: { jsonl: masked } })).json()).toMatchObject({ imported: 1, redacted: true })
    const malformed = await call('/api/memokit/import', { method: 'POST', cookie, body: { jsonl: '{bad' } })
    expect(malformed.status).toBe(400)
  })

  it('enforces API key read/write scopes and revocation (TC-15)', async () => {
    const { cookie } = await bootstrapAdmin('ops-api')
    const readResponse = await call('/api/memokit/api-keys', { method: 'POST', cookie, body: { name: 'Read key', scope: 'read' } })
    expect(readResponse.status).toBe(201)
    const readKey = await readResponse.json<{ id: number; token: string }>()
    const readHeaders = { Authorization: `Bearer ${readKey.token}` }
    expect((await call('/api/v1/memokit/health', { headers: readHeaders })).status).toBe(200)
    expect((await call('/api/v1/memokit/memories', { headers: readHeaders })).status).toBe(200)
    expect((await call('/api/v1/memokit/memories', { headers: readHeaders, method: 'POST', body: { content: 'Forbidden' } })).status).toBe(403)
    const writeResponse = await call('/api/memokit/api-keys', { method: 'POST', cookie, body: { name: 'Write key', scope: 'write' } })
    const writeKey = await writeResponse.json<{ id: number; token: string }>()
    const writeHeaders = { Authorization: `Bearer ${writeKey.token}` }
    const api = '/api/v1/memokit'
    const saved = await call(`${api}/memories`, { headers: writeHeaders, method: 'POST', body: { content: 'Created over HTTP API' } })
    expect(saved.status).toBe(201)
    const { id } = await saved.json<{id:number}>()
    for (const action of ['search', 'recall']) {
      expect(await (await call(`${api}/${action}`, { headers: readHeaders, method: 'POST', body: { query: 'Created' } })).json()).toMatchObject({ items: [{ id }] })
    }
    expect((await call(`${api}/memories/${id}`, { headers: readHeaders, method: 'PATCH', body: { pinned: true } })).status).toBe(403)
    expect((await call(`${api}/memories/${id}`, { headers: writeHeaders, method: 'PATCH', body: { pinned: true } })).status).toBe(200)
    expect(await (await call(`${api}/memories/${id}`, { headers: readHeaders })).json()).toMatchObject({ pinned: true })
    expect((await call(`${api}/docs/test`, { method: 'PUT', headers: writeHeaders, body: { title: 'Test', content: 'TOKEN=private' } })).status).toBe(200)
    expect(await (await call(`${api}/docs/test`, { headers: readHeaders })).json()).toMatchObject({ content: 'TOKEN=[RAHASIA_DISEMBUNYIKAN]' })
    expect((await call(`${api}/edges`, { method: 'POST', headers: readHeaders, body: {} })).status).toBe(403)
    expect(await (await call('/api/memokit/api-keys', { cookie })).text()).not.toContain(writeKey.token)
    await call(`/api/memokit/api-keys/${readKey.id}`, { method: 'DELETE', cookie })
    expect((await call('/api/v1/memokit/health', { headers: readHeaders })).status).toBe(401)
    expect((await call('/api/v1/memokit/health')).status).toBe(401)
  })
})
