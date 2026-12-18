import { describe, expect, it } from 'vitest';
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { inMain } from '../mcp/testing'

describe('Memokit relationship graph and time travel', () => {
  it('supersedes old facts atomically while preserving point-in-time recall (TC-10)', async () => {
    const { cookie } = await bootstrapAdmin('time-travel');
    const oldResponse = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'The office is in Jakarta.' } });
    expect(oldResponse.status).toBe(201);
    const old = await oldResponse.json<{ id: number; valid_from: string }>();
    const at = '2020-01-01T00:00:00.000Z'
    await inMain(state => { state.storage.sql.exec('UPDATE mk_memories SET valid_from=? WHERE id=?', at, old.id) })
    const freshResponse = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'The office is in Bandung.' } });
    expect(freshResponse.status).toBe(201);
    const fresh = await freshResponse.json<{ id: number }>();
    const edge = await call('/api/memokit/edges', { method: 'POST', cookie, body: { from_id: fresh.id, to_id: old.id, relation: 'supersedes' } });
    expect(edge.status).toBe(201);
    const graph = await call('/api/memokit/edges', { cookie });
    expect(await graph.json<{ edges: { from_id: number; to_id: number }[] }>()).toMatchObject({ edges: [{ from_id: fresh.id, to_id: old.id }] });
    const active = await call('/api/memokit/memories', { cookie });
    expect(await active.json<{ items: { id: number }[] }>()).toMatchObject({ items: [{ id: fresh.id }] });
    const historic = await call(`/api/memokit/memories?at=${encodeURIComponent(at)}`, { cookie });
    expect(await historic.json<{ items: { id: number }[] }>()).toMatchObject({ items: [{ id: old.id }] });
  });

  it('rejects self and cross-owner edges and returns forward and reverse relationships (TC-11)', async () => {
    const { cookie } = await bootstrapAdmin('graph-owner');
    const a = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Graph node A' } });
    const b = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Graph node B' } });
    const aId = (await a.json<{ id: number }>()).id, bId = (await b.json<{ id: number }>()).id;
    expect((await call('/api/memokit/edges', { method: 'POST', cookie, body: { from_id: aId, to_id: aId, relation: 'references' } })).status).toBe(400);
    const other = await accountSession(cookie)
    const foreign = await (await call('/api/memokit/memories', { method: 'POST', cookie: other, body: { content: 'Private' } })).json<{id:number}>()
    expect((await call('/api/memokit/edges', { method: 'POST', cookie, body: { from_id: aId, to_id: foreign.id, relation: 'references' } })).status).toBe(404)
    for (const relation of ['contradicts', 'references']) expect((await call('/api/memokit/edges', { method: 'POST', cookie, body: { from_id: aId, to_id: bId, relation } })).status).toBe(201);
    expect(await (await call(`/api/memokit/edges?id=${bId}`, { cookie })).json()).toMatchObject({ edges: [{ relation: 'references' }, { relation: 'contradicts' }] })
    const graph = await call(`/api/memokit/edges?id=${aId}`, { cookie });
    const result = await graph.json<{ edges: { from_id: number; to_id: number; from_content: string; to_content: string }[] }>();
    expect(result.edges).toHaveLength(2);
    expect(result.edges.every((edge) => edge.from_id === aId && edge.to_id === bId && edge.from_content === 'Graph node A' && edge.to_content === 'Graph node B')).toBe(true);
  });
});
