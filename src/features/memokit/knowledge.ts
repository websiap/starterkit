import type { RpcContext } from '@/server/plugin'
import { getSetting } from '@/features/settings/read'
import { fail, isFailure, isId, object, only, RELATIONS, type Doc, type Edge, type Space } from './contract'
import { protect } from './privacy'
import { chunkDocument, extractDocSlugs } from './chunker'
import { memoryRow } from './server'

const spaceFields = 'id,slug,title,description,created_at,updated_at'
const docFields = 'id,space_id,slug,title,created_at,updated_at'
const edgeFields = 'id,from_id,to_id,relation,weight,created_at'

export function listSpaces({ sql }: RpcContext, uid: number) {
  return sql.exec<Space>(`SELECT ${spaceFields} FROM mk_spaces WHERE user_id=? ORDER BY title COLLATE NOCASE`, uid).toArray()
}

export function saveSpace({ sql }: RpcContext, uid: number, input: unknown, id?: number) {
  if (!object(input) || !only(input, ['slug', 'title', 'description']) || typeof input.slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.slug)) return fail('Slug ruang hanya boleh huruf kecil, angka, dan tanda hubung.')
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120 || (input.description !== undefined && (typeof input.description !== 'string' || input.description.length > 500))) return fail('Data ruang tidak valid.')
  const secured = protect({ title: input.title.trim(), description: input.description ?? '' }, getSetting(sql, 'memokit.privacyMode'))
  if (isFailure(secured)) return secured
  const { title, description } = secured.value
  if (title.length > 120 || description.length > 500) return fail('Data ruang tidak valid.')
  if (id !== undefined && (!isId(id) || !sql.exec('SELECT id FROM mk_spaces WHERE id=? AND user_id=?', id, uid).toArray().length)) return fail('Ruang tidak ditemukan.', 404)
  const stamp = new Date().toISOString()
  const row = id === undefined
    ? sql.exec<Space>(`INSERT INTO mk_spaces(user_id,slug,title,description,created_at,updated_at) VALUES(?,?,?,?,?,?)
        ON CONFLICT(user_id,slug) DO NOTHING RETURNING ${spaceFields}`, uid, input.slug, title, description, stamp, stamp).toArray()[0]
    : sql.exec<Space>(`UPDATE OR IGNORE mk_spaces SET slug=?,title=?,description=?,updated_at=? WHERE id=? AND user_id=? RETURNING ${spaceFields}`,
        input.slug, title, description, stamp, id, uid).toArray()[0]
  return row ? { ...row, redacted: secured.redacted } : fail('Slug ruang sudah digunakan.', 409)
}

export function deleteSpace({ sql }: RpcContext, uid: number, id: number) {
  return isId(id) && sql.exec('DELETE FROM mk_spaces WHERE id=? AND user_id=? RETURNING id', id, uid).toArray().length
    ? { deleted: true } : fail('Ruang tidak ditemukan.', 404)
}

export function listDocs({ sql }: RpcContext, uid: number) {
  return sql.exec<Omit<Doc, 'content'>>(`SELECT ${docFields} FROM mk_documents WHERE user_id=? ORDER BY title COLLATE NOCASE`, uid).toArray()
}

export function getDoc({ sql }: RpcContext, uid: number, slug: string) {
  const doc = sql.exec<Doc>(`SELECT ${docFields},content FROM mk_documents WHERE slug=? AND user_id=?`, slug, uid).toArray()[0]
  if (!doc) return null
  const memories = sql.exec<{id: number; content: string}>(`SELECT m.id,m.content FROM mk_memories m JOIN mk_doc_links l ON l.memory_id=m.id
    WHERE l.doc_id=? AND m.user_id=? ORDER BY m.id`, doc.id, uid).toArray()
  return { ...doc, memories }
}

export function saveDoc({ sql, storage }: RpcContext, uid: number, input: unknown, slug?: string) {
  if (!object(input) || !only(input, ['space_id', 'slug', 'title', 'content'])) return fail('Data dokumen tidak valid.')
  const key = slug ?? input.slug
  if (typeof key !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(key) || (input.slug !== undefined && input.slug !== key)) return fail('Slug dokumen hanya boleh huruf kecil, angka, dan tanda hubung.')
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160) return fail('Judul dokumen wajib diisi dan maksimal 160 karakter.')
  if (typeof input.content !== 'string' || input.content.length > 100_000) return fail('Isi dokumen maksimal 100.000 karakter.')
  const space = input.space_id ?? null
  if (space !== null && (!isId(space) || !sql.exec('SELECT id FROM mk_spaces WHERE id=? AND user_id=?', space, uid).toArray().length)) return fail('Ruang tidak ditemukan.', 404)
  const secured = protect({ title: input.title.trim(), content: input.content }, getSetting(sql, 'memokit.privacyMode'))
  if (isFailure(secured)) return secured
  const { title, content } = secured.value
  if (title.length > 160 || content.length > 100_000) return fail('Dokumen terlalu panjang setelah penyamaran.')
  const existing = sql.exec('SELECT id,content FROM mk_documents WHERE user_id=? AND slug=?', uid, key).toArray()[0]
  if (existing && slug === undefined) return fail('Slug dokumen sudah digunakan.', 409)
  const stamp = new Date().toISOString()
  return storage.transactionSync(() => {
    const row = sql.exec<Doc>(`INSERT INTO mk_documents(user_id,space_id,slug,title,content,created_at,updated_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(user_id,slug) DO UPDATE SET space_id=excluded.space_id,title=excluded.title,content=excluded.content,updated_at=excluded.updated_at
      RETURNING ${docFields},content`, uid, space, key, title, content, stamp, stamp).one()
    if (existing?.content !== content) {
      if (existing) sql.exec('DELETE FROM mk_doc_chunks WHERE doc_id=?', row.id)
      for (const chunk of chunkDocument(content)) sql.exec(`INSERT INTO mk_doc_chunks(doc_id,user_id,seq,heading,content,created_at) VALUES(?,?,?,?,?,?)`,
        row.id, uid, chunk.seq, chunk.heading, chunk.content, stamp)
    }
    if (!existing) sql.exec(`INSERT INTO mk_doc_links(user_id,memory_id,doc_id) SELECT user_id,id,? FROM mk_memories WHERE user_id=? AND instr(content,?)>0`, row.id, uid, `[[${key}]]`)
    return { ...row, redacted: secured.redacted }
  })
}

export function deleteDoc({ sql }: RpcContext, uid: number, slug: string) {
  return sql.exec('DELETE FROM mk_documents WHERE slug=? AND user_id=? RETURNING id', slug, uid).toArray().length
    ? { deleted: true } : fail('Dokumen tidak ditemukan.', 404)
}

export function syncLinks(sql: SqlStorage, uid: number, id: number, content: string) {
  sql.exec('DELETE FROM mk_doc_links WHERE memory_id=? AND user_id=?', id, uid)
  const slugs = extractDocSlugs(content)
  if (slugs.length) sql.exec(`INSERT INTO mk_doc_links(user_id,memory_id,doc_id) SELECT user_id,?,id FROM mk_documents
    WHERE user_id=? AND slug IN (SELECT value FROM json_each(?))`, id, uid, JSON.stringify(slugs))
}

export function rebuildLinks(sql: SqlStorage, uid: number) {
  sql.exec('DELETE FROM mk_doc_links WHERE user_id=?', uid)
  for (const row of sql.exec<{id: number; content: string}>("SELECT id,content FROM mk_memories WHERE user_id=? AND instr(content,'[[')>0", uid)) {
    syncLinks(sql, uid, row.id, row.content)
  }
}

export function orphans(sql: SqlStorage, uid: number) {
  return sql.exec(`SELECT m.* FROM mk_memories m WHERE m.user_id=? AND m.pinned=0 AND m.decay_score<0.25
    AND m.created_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')
    AND NOT EXISTS(SELECT 1 FROM mk_edges e WHERE e.user_id=m.user_id AND (e.from_id=m.id OR e.to_id=m.id))
    ORDER BY m.decay_score,m.created_at`, uid).toArray().map(memoryRow)
}

export function createEdge({ sql, storage }: RpcContext, uid: number, input: unknown) {
  if (!object(input) || !only(input, ['from_id', 'to_id', 'relation', 'weight'])) return fail('Data relasi tidak valid.')
  const { from_id, to_id, relation, weight = 1 } = input
  if (!isId(from_id) || !isId(to_id)) return fail('Data relasi tidak valid.')
  if (from_id === to_id) return fail('Memori tidak dapat ditautkan ke dirinya sendiri.')
  if (typeof relation !== 'string' || !RELATIONS.some(r => r === relation)) return fail('Jenis relasi tidak valid.')
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1) return fail('Bobot relasi tidak valid.')
  const endpoints = sql.exec('SELECT id,valid_to FROM mk_memories WHERE user_id=? AND id IN (?,?)', uid, from_id, to_id).toArray()
  if (endpoints.length !== 2) return fail('Memori tujuan tidak ditemukan.', 404)
  if (relation === 'supersedes' && endpoints.some(row => row.valid_to !== null)) return fail('Memori yang sudah digantikan tidak dapat digantikan lagi.', 409)
  return storage.transactionSync(() => {
    const stamp = new Date().toISOString()
    const edge = sql.exec<Edge>(`INSERT INTO mk_edges(user_id,from_id,to_id,relation,weight,created_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT DO NOTHING RETURNING ${edgeFields}`, uid, from_id, to_id, relation, weight, stamp).toArray()[0]
    if (!edge) return fail('Relasi ini sudah ada.', 409)
    if (relation === 'supersedes') sql.exec('UPDATE mk_memories SET valid_to=?,superseded_by=?,updated_at=? WHERE id=? AND user_id=?', stamp, from_id, stamp, to_id, uid)
    return edge
  })
}

export function deleteEdge({ sql, storage }: RpcContext, uid: number, id: number) {
  return storage.transactionSync(() => {
    const edge = isId(id) && sql.exec<Edge>(`DELETE FROM mk_edges WHERE id=? AND user_id=? RETURNING ${edgeFields}`, id, uid).toArray()[0]
    if (!edge) return fail('Relasi tidak ditemukan.', 404)
    if (edge.relation === 'supersedes') sql.exec(`UPDATE mk_memories SET valid_to=NULL,superseded_by=NULL,updated_at=?
      WHERE id=? AND user_id=? AND superseded_by=?`, new Date().toISOString(), edge.to_id, uid, edge.from_id)
    return { deleted: true }
  })
}

export function getGraph({ sql }: RpcContext, uid: number, id?: number) {
  if (id !== undefined && (!isId(id) || !sql.exec('SELECT id FROM mk_memories WHERE id=? AND user_id=?', id, uid).toArray().length)) return fail('Memori tidak ditemukan.', 404)
  const edges = sql.exec<Edge & { from_content: string; to_content: string }>(`SELECT e.id,e.from_id,e.to_id,e.relation,e.weight,e.created_at,
    a.content AS from_content,b.content AS to_content FROM mk_edges e JOIN mk_memories a ON a.id=e.from_id AND a.user_id=e.user_id
    JOIN mk_memories b ON b.id=e.to_id AND b.user_id=e.user_id WHERE e.user_id=?${id === undefined ? '' : ' AND (e.from_id=? OR e.to_id=?)'}
    ORDER BY e.id DESC`, uid, ...id === undefined ? [] : [id, id]).toArray()
  return { edges, orphans: id === undefined ? orphans(sql, uid) : [] }
}
