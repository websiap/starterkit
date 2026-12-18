import { describe, expect, it } from 'vitest';
import { bootstrapAdmin, call } from '../../../tests/helpers';
import { inMain } from '../mcp/testing'

describe('Memokit spaces and documents', () => {
  it('validates unique space slugs and detaches related records on deletion (TC-08)', async () => {
    const { cookie } = await bootstrapAdmin('spaces');
    const spaceResponse = await call('/api/memokit/spaces', { method: 'POST', cookie, body: { slug: 'project-a', title: 'Project A' } });
    expect(spaceResponse.status).toBe(201);
    const space = await spaceResponse.json<{ id: number }>();
    expect((await call('/api/memokit/spaces', { method: 'POST', cookie, body: { slug: 'project-a', title: 'Duplicate' } })).status).toBe(409);

    const memoryResponse = await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'Space-bound memory', space_id: space.id } });
    expect(memoryResponse.status).toBe(201);
    const docResponse = await call('/api/memokit/docs', { method: 'POST', cookie, body: { slug: 'space-note', title: 'Space note', content: 'Details', space_id: space.id } });
    expect(docResponse.status).toBe(201);
    expect((await call(`/api/memokit/spaces/${space.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    const memory = await memoryResponse.json<{ id: number }>();
    expect(await (await call(`/api/memokit/memories/${memory.id}`, { cookie })).json()).toMatchObject({ space_id: null })
    expect(await (await call('/api/memokit/spaces', { cookie })).json()).toEqual([])
    expect(await (await call('/api/memokit/docs/space-note', { cookie })).json<{ space_id: number | null }>()).toMatchObject({ space_id: null });
  });

  it('chunks Markdown, queues obsolete chunk vectors, and syncs memory wikilinks both ways (TC-09)', async () => {
    const { cookie } = await bootstrapAdmin('documents');
    const doc = await call('/api/memokit/docs', { method: 'POST', cookie, body: { slug: 'linked-note', title: 'Linked note', content: '# Intro\n\nFirst paragraph.\n\n## Details\n\nSecond paragraph.' } });
    expect(doc.status).toBe(201);
    expect((await call('/api/memokit/memories', { method: 'POST', cookie, body: { content: 'See [[linked-note]] and [[missing-note]].' } })).status).toBe(201);
    const fetched = await call('/api/memokit/docs/linked-note', { cookie });
    expect(await fetched.json<{ memories: { content: string }[] }>()).toMatchObject({ memories: [{ content: 'See [[linked-note]] and [[missing-note]].' }] });
    const list = await call('/api/memokit/docs', { cookie });
    expect(await list.json()).toEqual(expect.arrayContaining([expect.objectContaining({ slug: 'linked-note' })]));
    const search = async (query: string) => (await call('/api/memokit/search', { cookie, method: 'POST', body: { query } })).json()
    expect(await search('Second')).toMatchObject({ items: [{ entity_type: 'chunk', heading: 'Details', slug: 'linked-note' }] })
    const linked = await (await call('/api/memokit/memories', { cookie })).json<{items:{id:number}[]}>()
    expect(await (await call(`/api/memokit/memories/${linked.items[0].id}`, { cookie })).json()).toMatchObject({ documents: [{ slug: 'linked-note' }] })
    const edit = await call('/api/memokit/docs/linked-note', { method: 'PUT', cookie, body: { title: 'Linked note', content: '# Revised\n\nUpdated content.' } });
    expect(edit.status).toBe(200);
    expect(await search('Second')).toMatchObject({ items: [] })
    expect(await search('Updated')).toMatchObject({ items: [{ heading: 'Revised' }] })
    expect(await inMain(state => state.storage.sql.exec("SELECT count(*) n FROM mk_vector_deletes WHERE vector_id LIKE 'c:%'").one().n)).toBe(2)
  });
});
